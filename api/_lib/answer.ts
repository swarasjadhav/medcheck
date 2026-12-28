// The AI answer for a search that matched no published claim. The order of checks is the safety
// design, so it lives here, separate from the database and the AI, where tests can drive it.
//
// Order: switch -> sign-in -> blocked -> consent -> safety gate -> cache -> daily limits ->
// drafter -> second-AI checker -> save as a draft for the team.
// No AI rating is shown to the person who asked. A draft that passed every check waits in the team's
// review queue and appears in the claims list, labeled "Drafted with AI help, checked by the MedCheck
// team", only after a team member approves it. Everything else goes to the team's Requests list.
// Diagnosis, treatment choice, medicine, and own-symptom or test-result questions go to Requests, for the team.
import type { KeyFinding } from "./key-findings.js";
import type { RatedDraft } from "./evidence-draft.js";
import { incompleteMessage, type PublicEvidence } from "./evidence.js";
import type { Assessment } from "./verdict.js";
import { adviceKind, gate } from "./safety.js";
import { questionKey } from "./same-question.js";
import type { QuickLink } from "./quicklinks.js";
import type { CheckResult } from "./verify.js";

// The label for a claim the AI published with no person. Kept for claims published that way before
// Dec 13; code no longer publishes any.
export const AI_ANSWER_LABEL = "Summarized by AI";
// 2: the AI also searches trusted health websites, so everyone is asked again.
// 3: the AI is now Google's Gemini, and screenshots can be sent too, so everyone is asked again.
// 4: a team member now reviews every AI draft before it's shown, so the consent text changed.
// 5: articles are now found by code (PubMed, Europe PMC, ClinicalTrials.gov, MedlinePlus), and a
//    checked AI summary can be shown right away, labeled as not yet reviewed, so everyone is asked again.
// 6: the AI no longer picks search words, and a claim that passes every check is added to MedCheck at once.
// 7: the web search (Tavily) gets the words typed
// 8: the AI may suggest other names for the claim's words (code still runs every search), and more
//    databases are searched.
export const CONSENT_VERSION = 8;
// Never pay twice for the same question: a checked answer is reused for 180 days, and a question
// the AI couldn't answer isn't retried for 30 days (the team has it on their list by then).
export const CACHE_DAYS = 180;
export const RETRY_FAILED_AFTER_DAYS = 30;
export const TO_TEAM =
  "The AI couldn't give a checked answer for this one, so we've sent it to the MedCheck team to research.";
export const NOT_ENOUGH_EVIDENCE =
  "We didn't find enough studies on this exact claim to give a rating, so the AI didn't guess. The sources on this page are everything our search found. We've sent the claim to the MedCheck team to research.";
export const INCOMPLETE = "The search didn't finish, so we aren't giving a verdict. This doesn't mean there are no studies. Please try again in a few minutes.";
/** Shown with an AI summary given before a team member has reviewed it. */
export const UNREVIEWED_LABEL =
  "AI summary of the articles above, not yet reviewed by the MedCheck team. The rating is worked out by code from the studies, and a second AI checked every sentence against them.";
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
  draft: (claim: string) => Promise<RatedDraft>;
  /** Searches first, before anything is counted or paid for. Not complete: nothing is rated. */
  prepare?: (claim: string) => Promise<PublicEvidence>;
  verify: (claim: string, d: RatedDraft) => Promise<CheckResult>;
  addSpend: (usd: number) => Promise<void>;
  /** Keeps a private record (ai_drafts). Returns its id, used for reports. */
  record: (claim: string, normalized: string, stored: StoredAnswer, cost: number) => Promise<string | null>;
  /** Saves the answer as a draft claim in the team's review queue. Never publishes it.
   *  Returns the id the claim will have once a team member approves it. */
  saveDraft: (claim: string, d: RatedDraft, check: CheckResult) => Promise<string | null | undefined | SavedClaim>;
  sendToTeam: (claim: string) => Promise<void>;
  /** Show a checked AI summary and rating to the person right away, labeled as not yet reviewed by
   *  the team (Vercel setting AI_SHOW_ANSWERS_NOW, on unless set to "false"). Off: only the waiting
   *  message is shown until a team member approves it, as before. */
  showNow?: boolean;
};

/** What the person sees of a checked AI summary: the rating, the summary lines, and the sources each
 *  line cites (by number into sources). Only retrieved sources can be listed: the drafter's code
 *  checks refuse any line that cites something the search didn't find. */
export type PublicAnswer = {
  rating: string;
  short: string;
  sentences: { text: string; refs: number[] }[];
  limitations: { text: string; refs: number[] }[];
  sources: { title: string; url: string; journal: string; year: number | null; study_type: string | null }[];
  label: string;
  /** The verdict, the confidence and the reasons for both (verdict.ts). */
  assessment?: Assessment;
  research?: PublicEvidence;
};

export function publicAnswer(d: StoredAnswer): PublicAnswer | null {
  if (!isFinishedDraft(d) || !d.rating || !d.short || !d.sentences?.length) return null;
  const sources = (d.sources ?? []).filter((s) => /^https:\/\//.test(s.url));
  const keyOf = (s: (typeof sources)[number]) => s.pmid ?? s.site_id ?? "";
  const refs = (l: { pmids: string[]; sites?: string[] }) => [...l.pmids, ...(l.sites ?? [])]
    .map((id) => sources.findIndex((s) => keyOf(s) === id) + 1).filter((n) => n > 0);
  const lines = (list: { text: string; pmids: string[]; sites?: string[] }[] = []) =>
    list.map((l) => ({ text: l.text, refs: [...new Set(refs(l))] }));
  return {
    rating: d.rating, short: d.short, sentences: lines(d.sentences), limitations: lines(d.limitations),
    sources: sources.map((s) => ({ title: s.title, url: s.url, journal: s.journal, year: s.year, study_type: s.study_type })),
    label: UNREVIEWED_LABEL,
    ...(d.assessment ? { assessment: d.assessment } : {}), ...(d.research ? { research: d.research } : {}),
  };
}

const answerOf = (show: boolean | undefined, d: StoredAnswer) => {
  const a = show ? publicAnswer(d) : null;
  return a ? { answer: a } : {};
};

/** What saving returns when the claim may also have been added to MedCheck straight away. */
export type SavedClaim = { claimId: string | null; published: boolean };
export const ADDED =
  "This claim passed every check, so it's now in MedCheck for everyone, labeled \"Summarized by AI\". A MedCheck team member will still look it over.";

export type StoredAnswer = RatedDraft & { check: { pass: boolean; reasons: string[] }; team_claim_id?: string | null };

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

  const normalized = questionKey(g.text);
  const hit = await deps.cached(normalized);
  if (hit && isFinishedDraft(hit.result)) return { http: 200, body: { status: "in_review", message: IN_REVIEW, ...claimIdOf(hit.result.team_claim_id), ...answerOf(deps.showNow, hit.result) } };
  if (hit && Date.now() - Date.parse(hit.created_at) < RETRY_FAILED_AFTER_DAYS * 86_400_000) {
    return { http: 200, body: { status: "sent_to_team", message: TO_TEAM } };
  }

  // A failed database is never treated as "no evidence". It uses none of the person's daily answers.
  const stopped = (r: PublicEvidence | undefined) =>
    ({ http: 200, body: { status: "incomplete_search", message: r ? incompleteMessage(r) : INCOMPLETE, retry: true, ...(r ? { research: r } : {}) } });
  if (deps.prepare && !adviceKind(g.text)) {
    const r = await deps.prepare(g.text);
    if (!r.complete) return stopped(r);
  }

  if (!(await deps.takeQuota())) return err(429, "You've reached today's limit for AI answers. Try again tomorrow.");

  const d = await deps.draft(g.text);
  if (d.status === "incomplete_search") { await deps.addSpend(d.cost_usd ?? 0); return stopped(d.research); }
  let cost = d.cost_usd ?? 0;
  let check: CheckResult = { pass: false, reasons: ["The draft didn't pass the code checks."], tokens: { input: 0, output: 0 }, cost_usd: 0 };
  if (d.status === "ai_draft") {
    check = await deps.verify(g.text, d);
    cost += check.cost_usd;
  }
  await deps.addSpend(cost);

  // The draft goes to the team first, so the private record can keep the id its claim will have
  // (a person can ask to be told when that claim is approved; the id is not a rating).
  const saved = d.status === "ai_draft" ? (await deps.saveDraft(g.text, d, check)) ?? null : null;
  const teamClaimId = saved && typeof saved === "object" ? saved.claimId : saved;
  const published = Boolean(saved && typeof saved === "object" && saved.published && check.pass);
  const stored: StoredAnswer = { ...d, check: { pass: check.pass, reasons: check.reasons }, team_claim_id: teamClaimId };
  const id = await deps.record(g.text, normalized, stored, cost);

  if (!isFinishedDraft(stored)) {
    await deps.sendToTeam(g.text);
    // Too little evidence: say so plainly instead of guessing.
    const thin = d.status === "no_evidence" && !d.pubmed_failed;
    return { http: 200, body: { status: "sent_to_team", message: thin ? NOT_ENOUGH_EVIDENCE : TO_TEAM, ...(thin ? { reason: "not_enough_evidence" } : {}), ...(d.research ? { research: d.research } : {}), ...claimIdOf(teamClaimId) } };
  }
  if (published) return { http: 200, body: { status: "added", message: ADDED, id, ...claimIdOf(teamClaimId), ...answerOf(true, stored) } };
  return { http: 200, body: { status: "in_review", message: IN_REVIEW, id, ...claimIdOf(teamClaimId), ...answerOf(deps.showNow, stored) } };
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
  links: (claim: string) => Promise<QuickLink[] | Found>;
};
/** The article list with the record of the search behind it. */
export type Found = { links: QuickLink[]; research: PublicEvidence; findings?: KeyFinding[] };
/** A failure says so. It never looks like "nothing found". */
async function linksBody(claim: string, links: (claim: string) => Promise<QuickLink[] | Found>): Promise<Record<string, unknown>> {
  const out = await links(claim).catch(() => null);
  if (!out) return { status: "links", links: [], incomplete: INCOMPLETE };
  if (Array.isArray(out)) return { status: "links", links: out };
  return { status: "links", ...out, ...(out.research.complete ? {} : { incomplete: incompleteMessage(out.research) }) };
}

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
  return { http: 200, body: await linksBody(g.text, deps.links) };
}

/**
 * The direct search for everyone (api/search-sources.ts): real articles on the claim from
 * MedlinePlus, PubMed, Europe PMC and ClinicalTrials.gov, found by code. No AI, no sign-in, no rating
 * and no cost, so it works even when AI answers are off. The same safety gate as the AI answer:
 * dose and emergency claims get the gate's message, and questions about a person's own health get
 * no links (status "advice").
 */
export async function runSourceSearch(rawClaim: unknown, links: (claim: string) => Promise<QuickLink[] | Found>): Promise<AnswerResult> {
  const g = gate(rawClaim);
  if (!g.ok) return { http: 200, body: { status: g.kind, message: g.message } };
  if (adviceKind(g.text)) return { http: 200, body: { status: "advice", links: [] } };
  return { http: 200, body: await linksBody(g.text, links) };
}
