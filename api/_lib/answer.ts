// The AI answer for a search that matched no published claim. The order of checks is the safety
// design, so it lives here, separate from the database and the AI, where tests can drive it.
//
// Order: switch -> sign-in -> blocked -> consent -> safety gate -> cache -> daily limits ->
// drafter -> second-AI checker -> save (published as a claim only if the database allows it).
// Only an answer that passed every code check AND the checker is shown, labeled "Summarized by AI".
// Diagnosis, treatment choice, medicine, and own-symptom or test-result questions go to Requests, where the weekly job may pick general ones up.
import type { Draft } from "./agent.js";
import { MEDLINEPLUS_CREDIT } from "./medlineplus.js";
import { NLM_CREDIT } from "./pubmed.js";
import { gate, normalizeClaim } from "./safety.js";
import { noDashes } from "./text.js";
import type { CheckResult } from "./verify.js";

// The team's wording: the AI only summarizes the sources it shows; it doesn't make anything up.
export const AI_ANSWER_LABEL = "Summarized by AI";
// 2: the AI also searches trusted health websites, so everyone is asked again.
// 3: the AI is now Google's Gemini, and screenshots can be sent too, so everyone is asked again.
export const CONSENT_VERSION = 3;
// Never pay twice for the same question: a checked answer is reused for 180 days, and a question
// the AI couldn't answer isn't retried for 30 days (the team has it on their list by then).
export const CACHE_DAYS = 180;
export const RETRY_FAILED_AFTER_DAYS = 30;
export const TO_TEAM =
  "The AI couldn't give a checked answer for this one, so we've sent it to the MedCheck team to research.";

export type AnswerDeps = {
  enabled: () => Promise<boolean>;
  userId: string | null;
  isBlocked: () => Promise<boolean>;
  consentVersion: () => Promise<number>;
  /** The newest earlier AI answer for the same words (up to CACHE_DAYS old), shown or not. */
  cached: (normalized: string) => Promise<{ id: string; result: StoredAnswer; created_at: string } | null>;
  takeQuota: () => Promise<boolean>;
  draft: (claim: string) => Promise<Draft>;
  verify: (claim: string, d: Draft) => Promise<CheckResult>;
  addSpend: (usd: number) => Promise<void>;
  /** Keeps a private record (ai_drafts). Returns its id, used for reports. */
  record: (claim: string, normalized: string, stored: StoredAnswer, cost: number) => Promise<string | null>;
  /** Saves the answer as a draft claim; the database publishes it only if every rule holds.
   *  Returns the new claim's id when it was published to the claims list. */
  saveDraft: (claim: string, d: Draft, check: CheckResult) => Promise<string | null | void>;
  sendToTeam: (claim: string) => Promise<void>;
};

export type StoredAnswer = Draft & { check: { pass: boolean; reasons: string[] } };

export type AnswerResult =
  | { http: number; body: Record<string, unknown> };

const err = (http: number, error: string): AnswerResult => ({ http, body: { error } });

export async function runAnswer(rawClaim: unknown, deps: AnswerDeps): Promise<AnswerResult> {
  if (!(await deps.enabled())) return err(503, "AI answers are turned off right now.");
  if (!deps.userId) return err(401, "Please sign in to ask the AI.");
  if (await deps.isBlocked()) return err(403, "AI answers aren't available on this account.");
  if ((await deps.consentVersion()) < CONSENT_VERSION) return err(403, "consent_needed");

  const g = gate(rawClaim);
  if (!g.ok) return { http: 200, body: { status: g.kind, message: g.message } };

  const normalized = normalizeClaim(g.text);
  const hit = await deps.cached(normalized);
  if (hit && isShowable(hit.result)) return { http: 200, body: publicView(hit.id, hit.result) };
  if (hit && Date.now() - Date.parse(hit.created_at) < RETRY_FAILED_AFTER_DAYS * 86_400_000) {
    return { http: 200, body: { status: "sent_to_team", message: TO_TEAM } };
  }

  if (!(await deps.takeQuota())) return err(429, "You've reached today's limit for AI answers. Try again tomorrow.");

  const d = await deps.draft(g.text);
  let cost = d.cost_usd ?? 0;
  let check: CheckResult = { pass: false, reasons: ["The draft didn't pass the code checks."], tokens: { input: 0, output: 0 }, cost_usd: 0 };
  if (d.status === "ai_draft") {
    check = await deps.verify(g.text, d);
    cost += check.cost_usd;
  }
  await deps.addSpend(cost);

  const stored: StoredAnswer = { ...d, check: { pass: check.pass, reasons: check.reasons } };
  const id = await deps.record(g.text, normalized, stored, cost);

  const shown = d.status === "ai_draft" && check.pass && d.category === "general_health_claim";
  const addedClaimId = d.status === "ai_draft" ? await deps.saveDraft(g.text, d, check) : null;
  if (!shown) {
    await deps.sendToTeam(g.text);
    return { http: 200, body: { status: "sent_to_team", message: TO_TEAM } };
  }
  return { http: 200, body: { ...publicView(id, stored), ...(addedClaimId ? { added_claim_id: addedClaimId } : {}) } };
}

/** What the app gets: our own summary with study links. Never the abstracts. */
export function publicView(id: string | null, d: StoredAnswer) {
  return {
    id, status: "ai_answer", label: AI_ANSWER_LABEL,
    credit: [NLM_CREDIT, ...((d.sources ?? []).some((s) => s.url?.startsWith("https://medlineplus.gov/")) ? [MEDLINEPLUS_CREDIT] : [])].join(". "),
    rating: d.rating, short: noDashes(d.short),
    sentences: d.sentences?.map((l) => ({ ...l, text: noDashes(l.text) })),
    limitations: d.limitations?.map((l) => ({ ...l, text: noDashes(l.text) })),
    would_change: d.would_change, sources: d.sources,
  };
}

/** Cached answers are reused only if they were shown the first time. */
export function isShowable(d: StoredAnswer | null | undefined): boolean {
  return Boolean(d && d.status === "ai_draft" && d.check?.pass && d.category === "general_health_claim");
}
