// POST /api/team-batch  { count?: number }
// Team only. Finds the next popular claims MedCheck doesn't have yet, for the Review screen's
// "Add claims" button: people's unanswered questions first, then the beliefs listed on the trusted
// sites' myth pages (read by our server, listed by Gemini), then the idea list. It drafts nothing:
// the screen then sends each claim to /api/team-draft one at a time, with the normal checks.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pickTopics } from "./_lib/autodraft.js";
import { knownClaims } from "./_lib/dedupe.js";
import { makeGen } from "./_lib/gemini.js";
import { findPopularClaims, pagesForToday, parsePageList } from "./_lib/popular.js";
import { adminClient, dailyBudgetUsd, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export const config = { maxDuration: 120 };
export const MAX_BATCH = 25;

const lines = async (file: string) =>
  (await readFile(path.join(process.cwd(), "data", file), "utf8").catch(() => ""))
    .split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(500).json({ error: "The AI isn't set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });
  const count = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(req.body?.count) || 5)));

  const [{ data: reqRows }, known, ideas] = await Promise.all([
    admin.from("claim_requests").select("claim_text").eq("status", "new").order("created_at", { ascending: true }).limit(200),
    knownClaims(admin),
    lines("claim-ideas.txt"),
  ]);
  const requests = (reqRows ?? []).map((r) => r.claim_text as string);

  let popular: string[] = [];
  if (pickTopics(requests, [], known, count).length < count) {
    // Reading the pages is free; listing the beliefs is one small Gemini call per page.
    const { data: allowed } = await admin.rpc("take_ai_quota", { p_user: null, p_user_limit: 0, p_budget_usd: dailyBudgetUsd() });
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
