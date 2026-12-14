// The AI answer for a search that matched no published claim. The order of checks is the safety
// design, so it lives here, separate from the database and the AI, where tests can drive it.
//
// Order: switch -> sign-in -> blocked -> consent -> safety gate -> cache -> daily limits ->
// drafter -> second-AI checker -> save as a draft for the team.
// No AI rating is shown to the person who asked. A draft that passed every check waits in the team's
// review queue and appears in the claims list, labeled "Drafted with AI help, checked by the MedCheck
// team", only after a team member approves it. Everything else goes to the team's Requests list.
// Diagnosis, treatment choice, medicine, and own-symptom or test-result questions go to Requests, for the team.
import type { Draft } from "./agent.js";
import { adviceKind, gate, normalizeClaim } from "./safety.js";
import type { QuickLink } from "./quicklinks.js";
import type { CheckResult } from "./verify.js";

// The label for a claim the AI published with no person. Kept for claims published that way before
// Dec 13; code no longer publishes any.
export const AI_ANSWER_LABEL = "Summarized by AI";
// 2: the AI also searches trusted health websites, so everyone is asked again.
// 3: the AI is now Google's Gemini, and screenshots can be sent too, so everyone is asked again.
// 4: a team member now reviews every AI draft before it's shown, so the consent text changed.
export const CONSENT_VERSION = 4;
// Never pay twice for the same question: a checked answer is reused for 180 days, and a question
// the AI couldn't answer isn't retried for 30 days (the team has it on their list by then).
export const CACHE_DAYS = 180;
export const RETRY_FAILED_AFTER_DAYS = 30;
export const TO_TEAM =
  "The AI couldn't give a checked answer for this one, so we've sent it to the MedCheck team to research.";
export const IN_REVIEW =
  "The AI found studies on this and drafted a rating. A MedCheck team member checks every AI draft before it's shown, so it will appear in the claims list once they approve it.";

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
  /** Saves the answer as a draft claim in the team's review queue. Never publishes it.
   *  Returns the id the claim will have once a team member approves it. */
  saveDraft: (claim: string, d: Draft, check: CheckResult) => Promise<string | null | undefined>;
  sendToTeam: (claim: string) => Promise<void>;
};

export type StoredAnswer = Draft & { check: { pass: boolean; reasons: string[] }; team_claim_id?: string | null };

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
  if (hit && isFinishedDraft(hit.result)) return { http: 200, body: { status: "in_review", message: IN_REVIEW, ...claimIdOf(hit.result.team_claim_id) } };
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

  // The draft goes to the team first, so the private record can keep the id its claim will have
  // (a person can ask to be told when that claim is approved; the id is not a rating).
  const teamClaimId = d.status === "ai_draft" ? (await deps.saveDraft(g.text, d, check)) ?? null : null;
  const stored: StoredAnswer = { ...d, check: { pass: check.pass, reasons: check.reasons }, team_claim_id: teamClaimId };
  const id = await deps.record(g.text, normalized, stored, cost);

  if (!isFinishedDraft(stored)) {
    await deps.sendToTeam(g.text);
    return { http: 200, body: { status: "sent_to_team", message: TO_TEAM, ...claimIdOf(teamClaimId) } };
  }
  return { http: 200, body: { status: "in_review", message: IN_REVIEW, id, ...claimIdOf(teamClaimId) } };
}

/** Only a plain claim id (letters, digits, hyphens) goes back to the app. */
function claimIdOf(v: unknown): { claim_id?: string } {
  return typeof v === "string" && /^[a-z0-9-]{1,80}$/.test(v) ? { claim_id: v } : {};
}

/** A finished draft that passed every check: it waits for the team, so it isn't drafted again. */
export function isFinishedDraft(d: StoredAnswer | null | undefined): boolean {
  return Boolean(d && d.status === "ai_draft" && d.check?.pass && d.category === "general_health_claim");
}

export type QuickDeps = Pick<AnswerDeps, "enabled" | "userId" | "isBlocked" | "consentVersion"> & {
  links: (claim: string) => Promise<QuickLink[]>;
};

/**
 * The instant first answer (ai-answer with quick: true): links to what MedlinePlus and PubMed have
 * on the claim, with no AI and no rating, shown while the full draft runs. Same checks first as the
 * full answer. Dose and emergency claims get the gate's message; questions about a person's own
 * health get no links (status "advice"), so they go to the team as before. Free: no daily limit.
 */
export async function runQuick(rawClaim: unknown, deps: QuickDeps): Promise<AnswerResult> {
  if (!(await deps.enabled())) return err(503, "AI answers are turned off right now.");
  if (!deps.userId) return err(401, "Please sign in to ask the AI.");
  if (await deps.isBlocked()) return err(403, "AI answers aren't available on this account.");
  if ((await deps.consentVersion()) < CONSENT_VERSION) return err(403, "consent_needed");
  const g = gate(rawClaim);
  if (!g.ok) return { http: 200, body: { status: g.kind, message: g.message } };
  if (adviceKind(g.text)) return { http: 200, body: { status: "advice", links: [] } };
  return { http: 200, body: { status: "links", links: await deps.links(g.text).catch(() => []) } };
}
