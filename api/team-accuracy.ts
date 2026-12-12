// POST /api/team-accuracy  { index: number }
// Team only. Runs one case of the accuracy test (the same test as scripts/eval-agent.ts) with the
// server's Gemini key, and returns the result. The Review screen's Accuracy test tab calls it once
// per case and scores the run. It writes nothing to the claims or the settings: turning on
// publishing without a person stays a step the team does in the Supabase SQL editor.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { runEvalCase } from "./_lib/accuracy.js";
import { makeGen } from "./_lib/gemini.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";
import { EVAL_CASES } from "../src/lib/accuracy-score.js";

export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: "The AI isn't set up yet: GEMINI_API_KEY is missing on this deployment." });
  }
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });

  const index = req.body?.index;
  if (!Number.isInteger(index) || index < 0 || index >= EVAL_CASES.length) return res.status(400).json({ error: "Unknown test case." });
  try {
    const row = await runEvalCase(EVAL_CASES[index], makeGen());
    // The test's cost is recorded with the rest of the day's AI spending.
    await admin.rpc("add_ai_spend", { p_cost_usd: row.cost_usd });
    return res.status(200).json({ row, total: EVAL_CASES.length });
  } catch (e) {
    return res.status(502).json({ error: `Gemini didn't answer for this case (${(e as Error).message ?? "unknown error"}). You can run the test again.` });
  }
}
