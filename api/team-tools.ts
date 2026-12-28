// POST /api/team-tools  Team only. Tools for the Review screen, in one file because Vercel's
// free Hobby plan allows at most 12 functions in the api folder.
//
// { action: "batch", count?: number }
//   Finds the next popular claims MedCheck doesn't have yet, for the "Add claims" tab: people's
//   unanswered questions first, then the beliefs listed on the trusted sites' myth pages (read by
//   our server, listed by Gemini), then the idea list. It drafts nothing: the screen then sends each
//   claim to /api/team-draft one at a time, with the normal checks.
//
// { action: "ideas" }
//   For "Draft every idea": the ideas in data/claim-ideas.txt that MedCheck doesn't have and the
//   idea-list run hasn't tried yet, and what the run has spent against its own cap
//   (AI_IDEA_LIST_BUDGET_USD). It drafts nothing: the screen sends each idea to /api/team-draft
//   with run: "idea list". No AI call, so it costs nothing.
//
// { action: "bulk-fix" | "bulk-undo", ids: string[] }
//   For "Fix and approve all" in Paused claims: applies the suggested fixes and puts the claims back,
//   or takes them out and restores the old text. Rules: api/_lib/bulk-fix.ts. No AI, so it works
//   while the AI features are off.
//
// { action: "bulk-new", ids: string[] }
//   For "Add many" in New claims: adds prepared claims from src/lib/new-claims.js. Medicines and
//   treatments are refused. Rules: api/_lib/bulk-new.ts. No AI.
//
// { action: "totals" }
//   For the Totals tab: how many claims, accounts, requests and reports there are. Totals only, nothing
//   about one person. Rules: api/_lib/team-totals.ts. No AI.
//
// { action: "accuracy", index: number, pmids?: string[] }
//   Runs one case of the accuracy test (the same test as scripts/eval-agent.ts) with the server's
//   Gemini key and returns the result. The "Accuracy test" tab calls it once per case and scores
//   the run. It writes nothing to the claims or the settings: turning on the AI stays a line the
//   team pastes into the Supabase SQL editor.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { bulkFix } from "./_lib/bulk-fix.js";
import { bulkNew } from "./_lib/bulk-new.js";
import { teamTotals } from "./_lib/team-totals.js";
import { PubMedBusy, runEvalCase } from "./_lib/accuracy.js";
import { envSettings, pickTopics } from "./_lib/autodraft.js";
import { IDEA_LIST_RUN, makeDraftJob } from "./_lib/draftjob.js";
import { knownClaims } from "./_lib/dedupe.js";
import { GEMINI_PAUSED, teamAiReady, friendlyGeminiError, isDailyLimit, isGoogleServerError, isRateLimit, isTimeout, geminiCostUsd, makeGen, type GenFn } from "./_lib/gemini.js";
import { claudeReady } from "./_lib/claude.js";
import { alreadySummarized } from "./_lib/summary-store.js";
import { findPopularClaims, pagesForToday, parsePageList } from "./_lib/popular.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";
import { appBudgetUsd } from "./_lib/budget.js";
import { EVAL_CASES } from "../src/lib/accuracy-score.js";

export const config = { maxDuration: 300 };
export const MAX_BATCH = 25;

const lines = async (file: string) =>
  (await readFile(path.join(process.cwd(), "data", file), "utf8").catch(() => ""))
    .split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  const bulk = ["bulk-fix", "bulk-undo", "bulk-new"].includes(req.body?.action);
  if (!admin) return res.status(503).json({ error: "Not set up yet." });
  const totals = req.body?.action === "totals";
  if (!bulk && !totals && !teamAiReady()) {
    return res.status(503).json({ error: GEMINI_PAUSED });
  }
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });
  if (bulk) {
    try {
      if (req.body.action === "bulk-new") return res.status(200).json(await bulkNew(admin, req.body.ids));
      return res.status(200).json(await bulkFix(admin, req.body.ids, req.body.action === "bulk-undo"));
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : "That didn't work. Please try again." });
    }
  }
  if (totals) {
    try {
      return res.status(200).json(await teamTotals(admin));
    } catch (e) {
      console.error("team totals failed", e);
      return res.status(502).json({ error: "Couldn't count right now. Please try again." });
    }
  }
  if (req.body?.action === "batch") return batch(admin, req, res);
  if (req.body?.action === "accuracy") return accuracy(admin, req, res);
  if (req.body?.action === "ideas") return ideas(admin, res);
  return res.status(400).json({ error: "Unknown action." });
}

async function batch(admin: SupabaseClient, req: VercelRequest, res: VercelResponse) {
  const count = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(req.body?.count) || 5)));
  const [{ data: reqRows }, known, ideas] = await Promise.all([
    admin.from("claim_requests").select("claim_text").eq("status", "new").order("created_at", { ascending: true }).limit(200),
    knownClaims(admin),
    lines("claim-ideas.txt"),
  ]);
  // Visitors' own words aren't sent to Claude (api/_lib/claude.ts), so with Claude on only the requests
  // it already summarized, for someone who agreed to that, are drafted.
  const asked = (reqRows ?? []).map((r) => r.claim_text as string);
  const agreed = claudeReady() ? await alreadySummarized(admin, asked) : null;
  const requests = agreed ? asked.filter((c) => agreed.has(c)) : asked;

  let popular: string[] = [];
  if (pickTopics(requests, [], known, count).length < count) {
    // Reading the pages is free; listing the beliefs is one small Gemini call per page.
    const { data: allowed } = await admin.rpc("take_ai_quota", { p_user: null, p_user_limit: 0, p_budget_usd: await appBudgetUsd(admin) });
    if (allowed === true) {
      const pages = pagesForToday(parsePageList((await lines("myth-pages.txt")).join("\n")), 2);
      const found = await findPopularClaims(makeGen(), pages).catch(() => ({ claims: [] as string[], cost_usd: 0 }));
      if (found.cost_usd) await admin.rpc("add_ai_spend", { p_cost_usd: found.cost_usd });
      popular = found.claims;
    }
  }
  const topics = pickTopics(requests, ideas, known, count, popular);
  return res.status(200).json({ topics, from: { requests: requests.length, popular: popular.length } });
}

async function ideas(admin: SupabaseClient, res: VercelResponse) {
  const job = makeDraftJob(admin, makeGen(), IDEA_LIST_RUN);
  const [all, known, totals] = await Promise.all([lines("claim-ideas.txt"), job.known(), job.totals()]);
  const left = pickTopics([], all, known, all.length);
  const settings = envSettings(process.env);
  return res.status(200).json({
    left, total: all.length, spent_usd: totals.spent_usd, cap_usd: settings.ideaListBudgetUsd,
    // The nightly job drafts this many a night while ideas are left (when AI_CRON_ENABLED is true).
    per_night: settings.enabled ? settings.dailyIdeas : 0,
  });
}

// Vercel cuts a function off at 300 seconds, with no answer and no record of the cost. So no new AI call
// starts late, and the answer goes out before that.
const LAST_CALL_MS = 240_000, ANSWER_BY_MS = 285_000;
class TooSlow extends Error {
  constructor() { super("The AI took too long on this claim."); }
}

async function accuracy(admin: SupabaseClient, req: VercelRequest, res: VercelResponse) {
  const index = req.body?.index;
  if (!Number.isInteger(index) || index < 0 || index >= EVAL_CASES.length) return res.status(400).json({ error: "Unknown test case." });
  const started = Date.now();
  // What each call cost and how long it took, counted here so a claim that fails is counted too.
  let spent = 0;
  const steps: string[] = [];
  const timed = (gen: GenFn): GenFn => async (ask) => {
    if (Date.now() - started > LAST_CALL_MS) throw new TooSlow();
    const from = Date.now();
    const secs = () => `${Math.round((Date.now() - from) / 1000)}s`;
    try {
      const out = await gen(ask);
      spent += geminiCostUsd(ask.model, { input: out.usage.input_tokens, output: out.usage.output_tokens });
      steps.push(`${ask.model} ${secs()}, ${out.usage.input_tokens} in, ${out.usage.output_tokens} out`);
      return out;
    } catch (e) {
      steps.push(`${ask.model} ${secs()}, failed`);
      throw e;
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const record = async () => {
    clearTimeout(timer);
    console.log(`accuracy claim ${index + 1}: ${Math.round((Date.now() - started) / 1000)}s, $${spent.toFixed(3)}: ${steps.join("; ")}`);
    if (spent) await admin.rpc("add_ai_spend", { p_cost_usd: spent });
  };
  try {
    // A practice retest sends back the PMIDs the earlier run found, so the claim is rated from the same studies.
    const raw = req.body?.pmids;
    const pmids = Array.isArray(raw) ? raw.map(String).filter((p) => /^\d{1,9}$/.test(p)).slice(0, 60) : undefined;
    const row = await Promise.race([
      runEvalCase(EVAL_CASES[index], timed(makeGen(undefined, { retryBudgetMs: 150_000 })), { pmids }),
      new Promise<never>((_, no) => { timer = setTimeout(() => no(new TooSlow()), ANSWER_BY_MS); }),
    ]);
    await record();
    return res.status(200).json({ row: { ...row, cost_usd: spent, secs: Math.round((Date.now() - started) / 1000) }, total: EVAL_CASES.length });
  } catch (e) {
    console.error("accuracy test case failed", e);
    await record();
    if (e instanceof TooSlow) return res.status(503).json({ error: e.message, retry: true, reason: "slow" });
    // PubMed busy or down: the Review screen waits a minute and runs this claim again by itself,
    // so a PubMed outage never shows up as "no evidence".
    if (e instanceof PubMedBusy) return res.status(503).json({ error: `${e.message} Try again in a few minutes.`, retry: true, reason: "pubmed" });
    // Gemini slow or Google's servers busy: also waited out and rerun by the Review screen.
    if (isTimeout(e) || isGoogleServerError(e)) return res.status(503).json({ error: friendlyGeminiError(e), retry: true, reason: "slow" });
    // A per-minute limit: the Review screen waits a minute and runs this case again by itself.
    // A daily limit is not retried: the message says when Google resets it.
    const retry = isRateLimit(e) && !isDailyLimit(e);
    return res.status(retry ? 429 : 502).json({ error: friendlyGeminiError(e), retry, reason: isDailyLimit(e) ? "daily" : "" });
  }
}
