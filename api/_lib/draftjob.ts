// The two drafting jobs that run outside people's searches, and what they share:
//   - "idea list": the one-time run from Review > Add claims that drafts every idea in
//     data/claim-ideas.txt (api/team-tools.ts lists them, api/team-draft.ts drafts each one).
//   - "nightly new claims": the nightly job (api/cron-draft.ts) that finds new claims and drafts them.
// Each job has its own spending cap, separate from the app's AI_DAILY_BUDGET_USD, so neither ever
// uses up people's searches. Every claim a job tries, drafted or not, gets one row in ai_checks
// (checker.started_by names the job), which is how the job counts what it did and spent and never
// pays for the same claim twice. A claim that hit an error is tried again later.
// The nightly job also writes a "started" row just before each claim. Vercel stops a run at 5
// minutes without warning, so a claim that takes longer than that leaves a "started" row and
// nothing else. Those rows let the next run (1) see that another run is still going and wait, and
// (2) skip a claim that was cut off twice, instead of every later run getting stuck on it.
// Every draft waits in Review > Drafts for a team member, unless the nightly job's auto-publish
// switch is on (AI_CRON_AUTO_PUBLISH, off by default, see api/cron-draft.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftFromEvidence } from "./evidence-draft.js";
import { knownClaims, remember, type Known } from "./dedupe.js";
import { saveAgentDraft } from "./drafts.js";
import { friendlyGeminiError, isDailyLimit, isRateLimit, type GenFn } from "./gemini.js";
import { checkAndFix } from "./repair.js";

export const IDEA_LIST_RUN = "idea list";
export const NIGHTLY_RUN = "nightly new claims";
/** The outcome of a nightly row that records the cost of finding new claims, not a claim. */
export const FINDING = "finding new claims";
/** The outcome of the row written just before a claim is drafted. Not a result. */
export const STARTED = "started";
/** The outcome of a claim skipped because it ran past Vercel's time limit twice. Never tried again. */
export const CUT_OFF = "skipped: cut off by the time limit twice";
/** The outcome of a new claim skipped, before any AI, because PubMed has too few good studies on it. */
export const THIN = "skipped: not enough studies";
/** A "started" row newer than this, with nothing after it, means a run is still working on it. */
export const RUN_LOCK_MS = 6 * 60_000;

type JobRow = { claim_text: string | null; checker: unknown; est_cost_usd: number | null; created_at?: string | null };
const outcomeOf = (r: JobRow) => String((r.checker as { outcome?: string } | null)?.outcome ?? "");

/** Pure: what a job's rows add up to. Finding and started rows count toward spending, not toward claims. */
export function sumRows(rows: JobRow[]) {
  const claims = rows.filter((r) => ![FINDING, STARTED].includes(outcomeOf(r)));
  const tried = claims.filter((r) => ![CUT_OFF, THIN].includes(outcomeOf(r)));
  return {
    /** Claims the AI worked on to the end (drafted, sent to the team, no evidence, or an error). */
    tried: tried.length,
    spent_usd: Math.round(rows.reduce((s, r) => s + Number(r.est_cost_usd ?? 0), 0) * 1e6) / 1e6,
    /** Claims tried without an error, cut off twice, or with too few studies: never tried again. */
    done: claims.filter((r) => outcomeOf(r) !== "error").map((r) => String(r.claim_text ?? "")),
    /** Claims finished without an error (what counts toward a night's number). */
    finished: tried.filter((r) => outcomeOf(r) !== "error").length,
  };
}

/** Pure: for each claim, how many times it was started but never got a result after that start. */
function unfinishedStarts(rows: JobRow[]): Map<string, { count: number; last: number }> {
  const sorted = [...rows].sort((a, b) => Date.parse(String(a.created_at ?? 0)) - Date.parse(String(b.created_at ?? 0)));
  const open = new Map<string, { count: number; last: number }>();
  for (const r of sorted) {
    const o = outcomeOf(r);
    if (o === FINDING) continue;
    const key = String(r.claim_text ?? "").trim().toLowerCase();
    const cur = open.get(key) ?? { count: 0, last: 0 };
    if (o === STARTED) open.set(key, { count: cur.count + 1, last: Date.parse(String(r.created_at ?? 0)) || 0 });
    // A result closes the start just before it.
    else if (cur.count > 0) open.set(key, { count: cur.count - 1, last: cur.last });
  }
  return open;
}

/** Pure: true when another run started a claim less than RUN_LOCK_MS ago and hasn't finished it. */
export function runInProgress(rows: JobRow[], now = Date.now()): boolean {
  for (const v of unfinishedStarts(rows).values()) if (v.count > 0 && now - v.last < RUN_LOCK_MS) return true;
  return false;
}

/** Pure: true when this claim was started at least twice and cut off each time. */
export function wasCutOffTwice(rows: JobRow[], claim: string): boolean {
  return (unfinishedStarts(rows).get(claim.trim().toLowerCase())?.count ?? 0) >= 2;
}

/** Pure: a short reason for an error, for the job's record and the team's screen. */
export function errorReason(e: unknown): string {
  const friendly = friendlyGeminiError(e);
  if (friendly !== "Gemini didn't answer.") return friendly;
  const msg = String((e as Error)?.message ?? e ?? "").replace(/\s+/g, " ").trim();
  return msg ? msg.slice(0, 200) : friendly;
}

/**
 * Pure: the answer to send when drafting one idea failed. Google's limits stop the whole run
 * (429), because every other idea would fail the same way until the limit resets.
 */
export function ideaErrorResponse(e: unknown): { status: number; body: { error: string; reason: string } } {
  if (isDailyLimit(e)) {
    return { status: 429, body: { reason: "daily_limit", error: `${friendlyGeminiError(e)} Nothing was lost: press Draft all again after that, and it carries on with the ideas that are left.` } };
  }
  if (isRateLimit(e)) {
    return { status: 429, body: { reason: "rate_limit", error: `${friendlyGeminiError(e)} Wait a few minutes, then press Draft all again. It carries on with the ideas that are left.` } };
  }
  return { status: 502, body: { reason: "error", error: `The AI couldn't finish this one: ${errorReason(e)} It will be tried again next time.` } };
}

export function utcMidnight(now = new Date()): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

export function makeDraftJob(admin: SupabaseClient, gen: GenFn, startedBy: string) {
  const rows = async (since?: string): Promise<JobRow[]> => {
    let q = admin.from("ai_checks").select("claim_text, checker, est_cost_usd, created_at").contains("checker", { started_by: startedBy });
    if (since) q = q.gte("created_at", since);
    const { data, error } = await q.limit(10000);
    if (error) throw new Error(`Couldn't read the job's records: ${error.message}`);
    return (data ?? []) as JobRow[];
  };
  const log = async (claim: string, outcome: string, cost: number, reason?: string) => {
    await admin.from("ai_checks").insert({
      draft_id: null, claim_text: claim, passed: false, reasons: [reason ? `${outcome}: ${reason}` : outcome],
      checker: { started_by: startedBy, outcome }, est_cost_usd: cost,
    });
  };
  return {
    rows,
    log,
    totals: async (since?: string) => sumRows(await rows(since)),
    /** Claims MedCheck has (claims, drafts, recent AI searches) plus everything this job already tried. */
    known: async (): Promise<Known> => {
      const known = await knownClaims(admin);
      for (const c of sumRows(await rows()).done) remember(known, c);
      return known;
    },
    /** True when another run is in the middle of a claim for this job (see RUN_LOCK_MS). */
    busy: async () => runInProgress(await rows(new Date(Date.now() - RUN_LOCK_MS).toISOString())),
    /**
     * Drafts, checks and saves one claim for team review, and records it. Errors are recorded, then thrown.
     * nightly: writes a "started" row first and skips a claim that was cut off twice.
     * autoPublish: publishes a draft that passed the AI double-check (auto_publish_ai_draft); if
     * the database refuses, the draft stays in Review for the team. A draft the AI had to fix after
     * a first failed check always waits for the team.
     */
    draftOne: async (claim: string, userId: string | null = null, opts: { nightly?: boolean; autoPublish?: boolean; timeLeftMs?: () => number } = {}): Promise<{ cost_usd: number; outcome: string; claim_id?: string }> => {
      let cost = 0;
      if (opts.nightly) {
        if (wasCutOffTwice(await rows(), claim)) {
          await log(claim, CUT_OFF, 0);
          return { cost_usd: 0, outcome: CUT_OFF };
        }
        await log(claim, STARTED, 0);
      }
      try {
        const d = await draftFromEvidence(claim, { gen, admin, skipThin: true });
        cost = d.cost_usd;
        if (d.status !== "ai_draft") {
          // Questions that need a qualified person go to the team's Requests, like a person's search would.
          if (d.status === "team_only") await admin.from("claim_requests").insert({ user_id: userId, claim_text: claim });
          // The search didn't finish. That's a busy database, not an answer, so another run tries again.
          if (d.status === "incomplete_search") throw new Error(d.problems?.join(" ") || "The search didn't finish.");
          const outcome = d.status === "team_only" ? "sent to the team's Requests" : `no draft: ${String(d.status).replaceAll("_", " ")}`;
          await log(claim, outcome, cost, d.problems?.join(" "));
          return { cost_usd: cost, outcome };
        }
        const { draft, check } = await checkAndFix(claim, d, { gen, timeLeftMs: opts.timeLeftMs });
        cost += check.cost_usd;
        let outcome = check.fixed ? "waiting for the team: the AI fixed it, then it passed the AI check" : check.pass ? "waiting for the team: passed the AI check" : "waiting for the team: failed the AI check";
        const saved = await saveAgentDraft(admin, claim, draft, check, { createdBy: userId, startedBy, extra: { outcome }, costUsd: cost });
        if (opts.autoPublish && check.pass && !check.fixed) {
          const { error } = await admin.rpc("auto_publish_ai_draft", { p_draft: saved.draftId });
          outcome = error ? `waiting for the team: passed the AI check (not auto-published: ${error.message})` : "published: passed the AI check";
        }
        return { cost_usd: cost, outcome, claim_id: saved.claimId };
      } catch (e) {
        await log(claim, "error", cost, errorReason(e)).catch(() => {});
        throw e;
      }
    },
  };
}
