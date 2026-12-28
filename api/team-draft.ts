// POST /api/team-draft  { claim: string, claim_id?: string, auto_publish?: boolean, run?: "idea list" }
// Team only. Runs the AI evidence agent on a claim and saves the result as a draft for review.
// A second AI (the checker) double-checks it. The draft waits in the review screen and is
// published only by a team member's Approve tap. Nothing is ever published automatically.
// auto_publish: true only marks a run from the "Add claims" button in the job's log (older name).
// run: "idea list" is one claim of "Draft every idea" (Review > Add claims). Only ideas on
// data/claim-ideas.txt are taken, and it spends against its own cap (AI_IDEA_LIST_BUDGET_USD,
// default $6, all days together) instead of the app's daily AI budget, so it never uses up
// people's searches. Its records: api/_lib/draftjob.ts.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { draftFromEvidence } from "./_lib/evidence-draft.js";
import { GEMINI_PAUSED, makeGen, teamAiReady } from "./_lib/gemini.js";
import { saveAgentDraft } from "./_lib/drafts.js";
import { checkAndFix } from "./_lib/repair.js";
import { claudeReady, isVisitorsText, VISITORS_TEXT } from "./_lib/claude.js";
import { alreadySummarized } from "./_lib/summary-store.js";
import { gate, normalizeClaim } from "./_lib/safety.js";
import { envSettings, ROOM_PER_CLAIM_USD } from "./_lib/autodraft.js";
import { IDEA_LIST_RUN, ideaErrorResponse, makeDraftJob } from "./_lib/draftjob.js";
import { isKnown } from "./_lib/dedupe.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";
import { appBudgetUsd, monthLeftUsd } from "./_lib/budget.js";

// One claim (draft and check) can take a few minutes.
export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin || !teamAiReady()) return res.status(503).json({ error: GEMINI_PAUSED });
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });

  const g = gate(req.body?.claim);
  if (!g.ok) return res.status(400).json({ error: g.message, kind: g.kind });
  const claimId = typeof req.body?.claim_id === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(req.body.claim_id)
    ? req.body.claim_id : undefined;

  if (req.body?.run === IDEA_LIST_RUN) return ideaListClaim(admin, user.id, g.text, res);

  // What a visitor typed isn't sent to Claude, unless they agreed to Claude and it already summarized
  // that claim. Everything else needs the team's own words.
  if (claudeReady()) {
    const { data: asked, error } = await admin.from("claim_requests").select("claim_text").or(`user_id.is.null,user_id.neq.${user.id}`).limit(10000);
    if (error) return res.status(500).json({ error: "Couldn't check whether a visitor sent this claim. Please try again." });
    const agreed = await alreadySummarized(admin, [g.text]);
    if (!agreed.size && isVisitorsText(g.text, (asked ?? []).map((r) => String(r.claim_text)))) return res.status(400).json({ error: VISITORS_TEXT, kind: "visitor_text" });
  }

  // The same goes for claims people added themselves (api/submit-claim.ts).
  if (claudeReady()) {
    const { data: added, error } = await admin.from("claim_drafts").select("content").eq("origin", "request").or(`created_by.is.null,created_by.neq.${user.id}`).limit(10000);
    if (error) return res.status(500).json({ error: "Couldn't check whether a visitor sent this claim. Please try again." });
    if (isVisitorsText(g.text, (added ?? []).map((r) => String(r.content?.claim ?? "")))) return res.status(400).json({ error: VISITORS_TEXT, kind: "visitor_text" });
  }

  // Team runs count against the app's daily budget, not a person's limit.
  const { data: allowed, error: qErr } = await admin.rpc("take_ai_quota", {
    p_user: null, p_user_limit: 0, p_budget_usd: await appBudgetUsd(admin),
  });
  if (qErr) return res.status(500).json({ error: "Couldn't check today's AI budget." });
  if (!allowed) return res.status(429).json({ error: "Today's AI budget is used up. It resets at midnight UTC." });

  const started = Date.now();
  const gen = makeGen();
  const drafted = await draftFromEvidence(g.text, { gen, admin });
  await admin.rpc("add_ai_spend", { p_cost_usd: drafted.cost_usd });

  if (drafted.status === "incomplete_search") return res.status(503).json({ error: drafted.problems?.join(" "), reason: "incomplete_search" });
  if (drafted.status !== "ai_draft") {
    if (drafted.status === "team_only") await admin.from("claim_requests").insert({ user_id: user.id, claim_text: g.text });
    return res.status(200).json({ status: drafted.status, category: drafted.category, problems: drafted.problems ?? [] });
  }
  // The checker (a second, different AI) double-checks it, with one try at fixing its wording.
  // Saved either way, with its reasons.
  const { draft, check } = await checkAndFix(g.text, drafted, { gen, timeLeftMs: () => 280_000 - (Date.now() - started) });
  await admin.rpc("add_ai_spend", { p_cost_usd: check.cost_usd });
  const batch = req.body?.auto_publish === true;
  const saved = await saveAgentDraft(admin, g.text, draft, check, { claimId, createdBy: user.id, ...(batch ? { startedBy: "team batch" } : {}) });
  return res.status(200).json({ status: "saved", ...saved, rating: draft.rating, check: { pass: check.pass, reasons: check.reasons } });
}

async function ideaListClaim(admin: NonNullable<ReturnType<typeof adminClient>>, userId: string, claim: string, res: VercelResponse) {
  const ideas = (await readFile(path.join(process.cwd(), "data", "claim-ideas.txt"), "utf8").catch(() => ""))
    .split("\n").map((l) => normalizeClaim(l.trim())).filter(Boolean);
  if (!ideas.includes(normalizeClaim(claim))) return res.status(400).json({ error: "That isn't on the idea list." });
  const started = Date.now();
  const job = makeDraftJob(admin, makeGen(), IDEA_LIST_RUN);
  const cap = envSettings(process.env).ideaListBudgetUsd;
  const [totals, known] = await Promise.all([job.totals(), job.known()]);
  if ((await monthLeftUsd(admin)) < ROOM_PER_CLAIM_USD) {
    return res.status(429).json({ error: "This month's AI spending cap is reached. It starts again on the 1st, or raise AI_MONTHLY_BUDGET_USD in Vercel and redeploy.", spent_usd: totals.spent_usd });
  }
  if (totals.spent_usd + ROOM_PER_CLAIM_USD > cap) {
    return res.status(429).json({ error: `The idea list's spending cap ($${cap}) is reached. Raise AI_IDEA_LIST_BUDGET_USD in Vercel and redeploy to go on.`, spent_usd: totals.spent_usd });
  }
  // Already a claim or draft, or tried by an earlier run: nothing to pay for.
  if (isKnown(known, claim)) return res.status(200).json({ status: "skipped", outcome: "already in MedCheck", cost_usd: 0 });
  let r;
  try {
    r = await job.draftOne(claim, userId, { timeLeftMs: () => 280_000 - (Date.now() - started) });
  } catch (e) {
    console.error("idea list draft failed:", e);
    const { status, body } = ideaErrorResponse(e);
    return res.status(status).json(body);
  }
  return res.status(200).json({ status: r.claim_id ? "saved" : "no_draft", outcome: r.outcome, cost_usd: r.cost_usd, claim_id: r.claim_id });
}
