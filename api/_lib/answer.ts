// The AI answer for a search that matched no published claim. The order of checks is the safety
// design, so it lives here, separate from the database and the AI, where tests can drive it.
//
// Order: switch -> sign-in -> blocked -> consent -> safety gate -> cache -> daily limits ->
// drafter -> second-AI checker -> save as a draft for the team. Only an answer that passed every
// code check AND the checker is shown, always labeled. Everything else goes to the team.
import type { Draft } from "./agent.js";
import { NLM_CREDIT } from "./pubmed.js";
import { gate, normalizeClaim } from "./safety.js";
import type { CheckResult } from "./verify.js";

export const AI_ANSWER_LABEL = "AI answer, checked by a second AI, not by a person";
export const CONSENT_VERSION = 1;
export const TO_TEAM =
  "The AI couldn't give a checked answer for this one, so we've sent it to the MedCheck team to research.";

export type AnswerDeps = {
  enabled: () => Promise<boolean>;
  userId: string | null;
  isBlocked: () => Promise<boolean>;
  consentVersion: () => Promise<number>;
  cached: (normalized: string) => Promise<{ id: string; result: StoredAnswer } | null>;
  takeQuota: () => Promise<boolean>;
  draft: (claim: string) => Promise<Draft>;
  verify: (claim: string, d: Draft) => Promise<CheckResult>;
  addSpend: (usd: number) => Promise<void>;
  /** Keeps a private record (ai_drafts). Returns its id, used for reports. */
  record: (claim: string, normalized: string, stored: StoredAnswer, cost: number) => Promise<string | null>;
  /** Saves the answer as a draft claim in the team's review queue. Never publishes. */
  saveDraft: (claim: string, d: Draft, check: CheckResult) => Promise<void>;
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
  if (hit) return { http: 200, body: publicView(hit.id, hit.result) };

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
  if (d.status === "ai_draft") await deps.saveDraft(g.text, d, check);
  if (!shown) {
    await deps.sendToTeam(g.text);
    return { http: 200, body: { status: "sent_to_team", message: TO_TEAM } };
  }
  return { http: 200, body: publicView(id, stored) };
}

/** What the app gets: our own summary with study links. Never the abstracts. */
export function publicView(id: string | null, d: StoredAnswer) {
  return {
    id, status: "ai_answer", label: AI_ANSWER_LABEL, credit: NLM_CREDIT,
    rating: d.rating, short: d.short, sentences: d.sentences, limitations: d.limitations,
    would_change: d.would_change, sources: d.sources,
  };
}

/** Cached answers are reused only if they were shown the first time. */
export function isShowable(d: StoredAnswer | null | undefined): boolean {
  return Boolean(d && d.status === "ai_draft" && d.check?.pass && d.category === "general_health_claim");
}
