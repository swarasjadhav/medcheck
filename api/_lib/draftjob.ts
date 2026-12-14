// The two drafting jobs that run outside people's searches, and what they share:
//   - "idea list": the one-time run from Review > Add claims that drafts every idea in
//     data/claim-ideas.txt (api/team-tools.ts lists them, api/team-draft.ts drafts each one).
//   - "nightly new claims": the nightly job (api/cron-draft.ts) that finds new claims and drafts them.
// Each job has its own spending cap, separate from the app's AI_DAILY_BUDGET_USD, so neither ever
// uses up people's searches. Every claim a job tries, drafted or not, gets one row in ai_checks
// (checker.started_by names the job), which is how the job counts what it did and spent and never
// pays for the same claim twice. A claim that hit an error is tried again later.
// Every draft waits in Review > Drafts for a team member. Nothing is published by code.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftClaim, readers } from "./agent.js";
import { knownClaims, remember, type Known } from "./dedupe.js";
import { saveAgentDraft } from "./drafts.js";
import { friendlyGeminiError, isDailyLimit, isRateLimit, type GenFn } from "./gemini.js";
import { makeFindSites } from "./sites.js";
import { verifyDraft } from "./verify.js";

export const IDEA_LIST_RUN = "idea list";
export const NIGHTLY_RUN = "nightly new claims";
/** The outcome of a nightly row that records the cost of finding new claims, not a claim. */
export const FINDING = "finding new claims";

type JobRow = { claim_text: string | null; checker: unknown; est_cost_usd: number | null };
const outcomeOf = (r: JobRow) => String((r.checker as { outcome?: string } | null)?.outcome ?? "");

/** Pure: what a job's rows add up to. Finding rows count toward spending, not toward claims. */
export function sumRows(rows: JobRow[]) {
  const claims = rows.filter((r) => outcomeOf(r) !== FINDING);
  return {
    tried: claims.length,
    spent_usd: Math.round(rows.reduce((s, r) => s + Number(r.est_cost_usd ?? 0), 0) * 1e6) / 1e6,
    /** Claims tried without an error: never tried again. */
    done: claims.filter((r) => outcomeOf(r) !== "error").map((r) => String(r.claim_text ?? "")),
  };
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
    let q = admin.from("ai_checks").select("claim_text, checker, est_cost_usd").contains("checker", { started_by: startedBy });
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
    /** Drafts, checks and saves one claim for team review, and records it. Errors are recorded, then thrown. */
    draftOne: async (claim: string, userId: string | null = null): Promise<{ cost_usd: number; outcome: string; claim_id?: string }> => {
      let cost = 0;
      try {
        const d = await draftClaim(claim, { ...readers(gen), findSites: makeFindSites(gen) });
        cost = d.cost_usd;
        if (d.status !== "ai_draft") {
          // Questions that need a qualified person go to the team's Requests, like a person's search would.
          if (d.status === "team_only") await admin.from("claim_requests").insert({ user_id: userId, claim_text: claim });
          const outcome = d.status === "team_only" ? "sent to the team's Requests" : `no draft: ${String(d.status).replaceAll("_", " ")}`;
          await log(claim, outcome, cost);
          return { cost_usd: cost, outcome };
        }
        const check = await verifyDraft(claim, d, { gen });
        cost += check.cost_usd;
        const outcome = check.pass ? "waiting for the team: passed the AI check" : "waiting for the team: failed the AI check";
        const saved = await saveAgentDraft(admin, claim, d, check, { createdBy: userId, startedBy, extra: { outcome }, costUsd: cost });
        return { cost_usd: cost, outcome, claim_id: saved.claimId };
      } catch (e) {
        await log(claim, "error", cost, errorReason(e)).catch(() => {});
        throw e;
      }
    },
  };
}
