// The logic of the two drafting jobs, kept pure so tests can drive it. Their database side is in
// api/_lib/draftjob.ts.
//
// The idea list (one time): Review > Add claims > "Draft every idea" drafts every idea in
// data/claim-ideas.txt, a few at a time, until all are tried or its own spending cap
// (AI_IDEA_LIST_BUDGET_USD, default $6, counted across all days) is reached.
//
// The nightly job: while the idea list still has ideas, each night drafts AI_CRON_DAILY_IDEAS
// (default 25) of them, against the idea list's own cap. Once the list is empty, each night it
// finds up to AI_CRON_DAILY_CLAIMS (default 25) NEW health claims
// people commonly hear, then drafts them. New claims come from the trusted sites' myth-and-fact pages
// first, then from Gemini listing common health beliefs. Either way the source only suggests WHAT to
// check: each claim is researched from scratch on PubMed and the trusted sites like any other.
// New claims are looked up on PubMed first (pickWellStudied): the best studied are drafted first, and
// those with fewer than MIN_GOOD_STUDIES reviews, guidelines and trials are skipped at no cost.
// A new claim is also dropped when it is: already a claim, alias, draft, idea or an earlier job's claim,
// or a near rewording of one; about a dose, a diagnosis, a treatment choice or a person's own
// symptoms; an emergency; not a real claim; or longer than 120 characters.
// Vercel stops a run after 5 minutes, which fits only 2 or 3 claims, so vercel.json starts the job
// several times each night; each run carries on from the job's own records. Its own daily cap is
// AI_CRON_DAILY_BUDGET_USD (default $1). AI_CRON_ENABLED must be "true" (off by default).
//
// Neither job counts toward the app's AI_DAILY_BUDGET_USD. Every draft waits in Review > Drafts for
// a team member, unless the nightly job's AI_CRON_AUTO_PUBLISH switch is on (see api/cron-draft.ts).
import { adviceKind, gate } from "./safety.js";
import { cleanReadClaim } from "./extras.js";
import { isKnown, remember, type Known } from "./dedupe.js";
import { sameClaims } from "../../src/lib/search.js";
import { isDailyLimit, isRateLimit } from "./gemini.js";

export type Existing = { claim: string; aliases?: string[] };

export type NightlyDeps = {
  /** What the job already did today (UTC day): claims tried and everything it cost. */
  today: () => Promise<{ tried: number; spent_usd: number }>;
  /** Finds up to `want` new claims, already filtered (filterNewClaims), with what finding them cost. */
  findNew: (want: number) => Promise<{ claims: string[]; cost_usd: number }>;
  /** Drafts, checks and saves one claim for team review, and records it. */
  draft: (claim: string) => Promise<{ cost_usd: number; outcome: string }>;
  dailyClaims: number;
  dailyBudgetUsd: number;
  /** Milliseconds left before the server stops the run; no new claim starts after this. */
  timeLeftMs: () => number;
  /** The idea list, drafted first, a set number each night, until none are left. */
  ideas?: IdeaDeps;
};

export type IdeaDeps = {
  /** Ideas on data/claim-ideas.txt not yet in MedCheck or drafted, in order. */
  left: () => Promise<string[]>;
  /** Ideas drafted today (UTC day) without an error, by this job or the Review page's "Draft all". */
  doneToday: () => Promise<number>;
  /** Everything the idea list has cost so far, all days together, and its cap. */
  spentUsd: () => Promise<number>;
  capUsd: number;
  /** How many ideas a night (AI_CRON_DAILY_IDEAS, default 25). 0 skips the idea list. */
  perNight: number;
  /** Drafts, checks and saves one idea for team review, and records it as an idea-list claim. */
  draft: (claim: string) => Promise<{ cost_usd: number; outcome: string }>;
};

export type NightlyResult = {
  ran: boolean;
  reason?: string;
  /** "ideas" while the idea list still has ideas, then "new claims". */
  mode?: "ideas" | "new claims";
  found?: number;
  tried: { claim: string; outcome: string }[];
  spent_usd: number;
};

/** Why a run stops early on one of Google's limits, or null to go on with the next claim. */
export function limitStop(e: unknown): string | null {
  if (isDailyLimit(e)) return "Stopped: Google's free requests for today are used up. The next night carries on.";
  if (isRateLimit(e)) return "Stopped: Google's per-minute limit was reached. The next run carries on.";
  return null;
}

// The most one claim has cost in testing is an estimate; leave room for it before starting another.
export const ROOM_PER_CLAIM_USD = 0.05;
export const ROOM_PER_CLAIM_MS = 90_000;
export const MAX_NEW_CLAIM_LENGTH = 120;

export function envSettings(env: Record<string, string | undefined>) {
  const num = (v: string | undefined, d: number, max: number) => {
    const n = v === undefined || v.trim() === "" ? NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : d;
  };
  return {
    enabled: (env.AI_CRON_ENABLED ?? "").trim().toLowerCase() === "true",
    dailyClaims: Math.floor(num(env.AI_CRON_DAILY_CLAIMS, 25, 50)),
    dailyBudgetUsd: num(env.AI_CRON_DAILY_BUDGET_USD, 1, 20),
    dailyIdeas: Math.floor(num(env.AI_CRON_DAILY_IDEAS, 25, 50)),
    ideaListBudgetUsd: num(env.AI_IDEA_LIST_BUDGET_USD, 6, 50),
    /** New drafts a night for published claims with news that could change their rating. 0 turns it off. */
    recheckDaily: Math.floor(num(env.AI_RECHECK_DAILY, 3, 20)),
    /** Publish nightly drafts that pass the AI double-check without waiting for the team. Off by default. */
    autoPublish: (env.AI_CRON_AUTO_PUBLISH ?? "").trim().toLowerCase() === "true",
  };
}

/** Picks the next topics: requests first, then popular claims, then ideas. Skips unsafe, empty and known claims. */
export function pickTopics(requests: string[], ideas: string[], known: Known, max: number, popular: string[] = []): string[] {
  const out: string[] = [];
  const seen: Known = { texts: new Set(known.texts), slugs: new Set(known.slugs) };
  for (const raw of [...requests, ...popular, ...ideas]) {
    if (out.length >= max) break;
    const g = gate(raw);
    if (!g.ok || isKnown(seen, g.text)) continue;
    remember(seen, g.text);
    out.push(g.text);
  }
  return out;
}

/** True when `text` is the same claim as one MedCheck has, in either direction, even reworded. Pure. */
export function nearDuplicate(text: string, existing: Existing[]): boolean {
  if (sameClaims(existing, text, 1).length) return true;
  const mine = [{ claim: text }];
  return existing.some((e) => [e.claim, ...(e.aliases ?? [])].some((p) => sameClaims(mine, p, 1).length > 0));
}

/** Keeps only new, safe, real claims, in order, at most `max`. Pure. */
export function filterNewClaims(candidates: string[], known: Known, existing: Existing[], max: number): string[] {
  const out: string[] = [];
  const seen: Known = { texts: new Set(known.texts), slugs: new Set(known.slugs) };
  const all = [...existing];
  for (const raw of candidates) {
    if (out.length >= max) break;
    const text = cleanReadClaim(String(raw ?? ""));
    if (!text || text.length > MAX_NEW_CLAIM_LENGTH) continue;
    if (adviceKind(text) || !gate(text).ok) continue;
    if (isKnown(seen, text) || nearDuplicate(text, all)) continue;
    remember(seen, text);
    all.push({ claim: text });
    out.push(text);
  }
  return out;
}

/** How many reviews, guidelines and trials PubMed must have on a new claim before the AI drafts it. */
export const MIN_GOOD_STUDIES = 3;

/** Puts the best-studied new claims first and drops those with too few good studies, using `count`
 *  (a free PubMed request each, no AI). Only the first `most` claims are looked up, so a run keeps
 *  its time for drafting. A claim PubMed couldn't be asked about is left for another night. */
export async function pickWellStudied(claims: string[], count: (claim: string) => Promise<number>, most = 20): Promise<{ keep: string[]; thin: string[] }> {
  const found: { claim: string; n: number }[] = [];
  for (const claim of claims.slice(0, most)) {
    try {
      found.push({ claim, n: await count(claim) });
    } catch {
      // PubMed is busy: not a sign that the claim has no studies.
    }
  }
  return {
    keep: found.filter((f) => f.n >= MIN_GOOD_STUDIES).sort((a, b) => b.n - a.n).map((f) => f.claim),
    thin: found.filter((f) => f.n < MIN_GOOD_STUDIES).map((f) => f.claim),
  };
}

/** The idea list's part of the night: up to `perNight` ideas a day, against the idea list's own cap. */
async function runIdeas(ideas: IdeaDeps, left: string[], timeLeftMs: () => number): Promise<NightlyResult> {
  const result: NightlyResult = { ran: false, mode: "ideas", tried: [], spent_usd: 0, found: left.length };
  const done = await ideas.doneToday();
  if (done >= ideas.perNight) return { ...result, reason: `Tonight's ${ideas.perNight} ideas from the idea list are done. ${left.length} are left.` };
  let spent = await ideas.spentUsd();
  for (const claim of left.slice(0, ideas.perNight - done)) {
    if (spent + ROOM_PER_CLAIM_USD > ideas.capUsd) { result.reason = `Stopped at the idea list's spending cap ($${ideas.capUsd}).`; break; }
    if (timeLeftMs() < ROOM_PER_CLAIM_MS) { result.reason = "Stopped before the time limit; the next run carries on."; break; }
    try {
      const r = await ideas.draft(claim);
      spent += r.cost_usd;
      result.ran = true;
      result.spent_usd = Math.round((result.spent_usd + r.cost_usd) * 1e6) / 1e6;
      result.tried.push({ claim, outcome: r.outcome });
    } catch (e) {
      result.tried.push({ claim, outcome: `error: ${e instanceof Error ? e.message : "unknown"}` });
      const stop = limitStop(e);
      if (stop) { result.reason = stop; break; }
    }
  }
  return result;
}

export async function runNightly(deps: NightlyDeps): Promise<NightlyResult> {
  // The idea list comes first, a set number each night; new claims start once it's empty.
  if (deps.ideas && deps.ideas.perNight > 0) {
    const left = await deps.ideas.left();
    if (left.length) return runIdeas(deps.ideas, left, deps.timeLeftMs);
  }
  const result: NightlyResult = { ran: false, mode: "new claims", tried: [], spent_usd: 0 };
  if (deps.dailyClaims <= 0 || deps.dailyBudgetUsd <= 0) return { ...result, reason: "The daily number of claims or the daily budget is 0." };
  const done = await deps.today();
  if (done.tried >= deps.dailyClaims) return { ...result, reason: `Today's ${deps.dailyClaims} new claims are done.` };
  let spent = done.spent_usd;
  if (spent + ROOM_PER_CLAIM_USD > deps.dailyBudgetUsd) return { ...result, reason: "Stopped at the job's daily budget." };
  const found = await deps.findNew(deps.dailyClaims - done.tried);
  spent += found.cost_usd;
  result.spent_usd = Math.round(found.cost_usd * 1e6) / 1e6;
  result.found = found.claims.length;
  if (!found.claims.length) return { ...result, reason: "No new claims were found this time." };
  result.ran = true;
  for (const claim of found.claims) {
    if (spent + ROOM_PER_CLAIM_USD > deps.dailyBudgetUsd) { result.reason = "Stopped at the job's daily budget."; break; }
    if (deps.timeLeftMs() < ROOM_PER_CLAIM_MS) { result.reason = "Stopped before the time limit; the next run carries on."; break; }
    try {
      const r = await deps.draft(claim);
      spent += r.cost_usd;
      result.spent_usd = Math.round((result.spent_usd + r.cost_usd) * 1e6) / 1e6;
      result.tried.push({ claim, outcome: r.outcome });
    } catch (e) {
      result.tried.push({ claim, outcome: `error: ${e instanceof Error ? e.message : "unknown"}` });
      const stop = limitStop(e);
      if (stop) { result.reason = stop; break; }
    }
  }
  return result;
}
