// POST /api/team-draft  { claim: string, claim_id?: string, auto_publish?: boolean }
// Team only. Runs the AI evidence agent on a claim and saves the result as a draft for review.
// A second AI (the checker) double-checks it. The draft waits in the review screen and is
// published by a team member's Approve tap, or, only if the team switched it on, automatically
// after passing the checker (general health claims only, labeled as not checked by a person).
// auto_publish: true marks a run from the "Add claims" button in the job's log.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { draftClaim, makeAsk } from "./_lib/agent.js";
import { makeGen } from "./_lib/gemini.js";
import { makeFindSites } from "./_lib/sites.js";
import { saveAgentDraft } from "./_lib/drafts.js";
import { verifyDraft } from "./_lib/verify.js";
import { gate } from "./_lib/safety.js";
import { adminClient, dailyBudgetUsd, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export const config = { maxDuration: 120 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(500).json({ error: "The AI isn't set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });

  const g = gate(req.body?.claim);
  if (!g.ok) return res.status(400).json({ error: g.message, kind: g.kind });
  const claimId = typeof req.body?.claim_id === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(req.body.claim_id)
    ? req.body.claim_id : undefined;

  // Team runs count against the app's daily budget, not a person's limit.
  const { data: allowed, error: qErr } = await admin.rpc("take_ai_quota", {
    p_user: null, p_user_limit: 0, p_budget_usd: dailyBudgetUsd(),
  });
  if (qErr) return res.status(500).json({ error: "Couldn't check today's AI budget." });
  if (!allowed) return res.status(429).json({ error: "Today's AI budget is used up. It resets at midnight UTC." });

  const gen = makeGen();
  const draft = await draftClaim(g.text, { ask: makeAsk(gen), findSites: makeFindSites(gen) });
  await admin.rpc("add_ai_spend", { p_cost_usd: draft.cost_usd });

  if (draft.status !== "ai_draft") {
    if (draft.status === "team_only") await admin.from("claim_requests").insert({ user_id: user.id, claim_text: g.text });
    return res.status(200).json({ status: draft.status, category: draft.category, problems: draft.problems ?? [] });
  }
  // The checker (a second, different AI) double-checks it. Saved either way, with its reasons.
  const check = await verifyDraft(g.text, draft, { gen });
  await admin.rpc("add_ai_spend", { p_cost_usd: check.cost_usd });
  const batch = req.body?.auto_publish === true;
  const saved = await saveAgentDraft(admin, g.text, draft, check, { claimId, createdBy: user.id, ...(batch ? { startedBy: "team batch" } : {}) });
  return res.status(200).json({ status: "saved", ...saved, rating: draft.rating, check: { pass: check.pass, reasons: check.reasons } });
}
