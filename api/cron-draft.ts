// GET /api/cron-draft: the weekly AI drafting job. Vercel Cron calls it (schedule in vercel.json).
// Off unless AI_CRON_ENABLED=true AND the database switch for publishing without a person is on
// with a passed accuracy test recorded (the same switch as AI answers). Needs CRON_SECRET, which
// Vercel sends with every cron call, so nobody else can start it. A draft that passes every check
// is published as "Summarized by AI" (the database re-checks the rules); the rest are held.
// What it picks and its limits: api/_lib/autodraft.ts.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { draftClaim, makeAsk } from "./_lib/agent.js";
import { makeGen } from "./_lib/gemini.js";
import { runAutoDraft, envSettings } from "./_lib/autodraft.js";
import { knownClaims } from "./_lib/dedupe.js";
import { saveAgentDraft } from "./_lib/drafts.js";
import { adminClient, dailyBudgetUsd } from "./_lib/server.js";
import { makeFindSites } from "./_lib/sites.js";
import { findPopularClaims, pagesForToday, parsePageList } from "./_lib/popular.js";
import { verifyDraft } from "./_lib/verify.js";

export const config = { maxDuration: 300 };
const STARTED_BY = "weekly AI job";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Not allowed." });
  const settings = envSettings(process.env);
  if (!settings.enabled) return res.status(200).json({ ran: false, reason: "AI_CRON_ENABLED isn't true." });
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(500).json({ error: "The AI isn't set up yet." });
  // No accuracy test recorded, or publishing without a person switched off: don't spend anything.
  const { data: on } = await admin.rpc("ai_answers_enabled");
  if (on !== true) return res.status(200).json({ ran: false, reason: "Turn on publishing without a person (after the accuracy test passes) first." });
  const gen = makeGen();
  const started = Date.now();

  const out = await runAutoDraft({
    ...settings,
    timeLeftMs: () => 280_000 - (Date.now() - started),
    alreadyRanThisWeek: async () => {
      const since = new Date(Date.now() - 6 * 86_400_000).toISOString();
      const { data } = await admin.from("ai_checks").select("id").gte("created_at", since)
        .contains("checker", { started_by: STARTED_BY }).limit(1);
      return Boolean(data?.length);
    },
    requests: async () => {
      const { data } = await admin.from("claim_requests").select("claim_text").eq("status", "new")
        .order("created_at", { ascending: true }).limit(200);
      return (data ?? []).map((r) => r.claim_text as string);
    },
    popular: async () => {
      const list = await readFile(path.join(process.cwd(), "data", "myth-pages.txt"), "utf8").catch(() => "");
      const found = await findPopularClaims(gen, pagesForToday(parsePageList(list), 1));
      if (found.cost_usd) await admin.rpc("add_ai_spend", { p_cost_usd: found.cost_usd });
      return found;
    },
    ideas: async () => {
      const text = await readFile(path.join(process.cwd(), "data", "claim-ideas.txt"), "utf8").catch(() => "");
      return text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    },
    known: () => knownClaims(admin),
    takeQuota: async () => {
      const { data, error } = await admin.rpc("take_ai_quota", { p_user: null, p_user_limit: 0, p_budget_usd: dailyBudgetUsd() });
      return !error && data === true;
    },
    draft: async (claim) => {
      const d = await draftClaim(claim, { ask: makeAsk(gen), findSites: makeFindSites(gen) });
      let cost = d.cost_usd;
      if (d.status !== "ai_draft") {
        await admin.rpc("add_ai_spend", { p_cost_usd: cost });
        return { cost_usd: cost, outcome: d.status };
      }
      const check = await verifyDraft(claim, d, { gen });
      cost += check.cost_usd;
      await admin.rpc("add_ai_spend", { p_cost_usd: cost });
      const saved = await saveAgentDraft(admin, claim, d, check, { autoPublish: true, startedBy: STARTED_BY });
      return { cost_usd: cost, outcome: saved.published === "yes_without_person" ? "published as Summarized by AI" : check.pass ? "held: passed the AI check, not published" : "held: failed the AI check" };
    },
  });
  return res.status(200).json(out);
}
