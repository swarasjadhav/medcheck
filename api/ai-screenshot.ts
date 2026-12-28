// POST /api/ai-screenshot  { image: "<base64>", mimeType: "image/jpeg" }
// The screenshot checker: Gemini reads the health claims in a picture of a social media post and
// sends back up to three, as plain sentences. Nothing is judged here. The person picks a claim,
// and the app checks it like any search: reviewed claims first, then an AI draft with every
// guardrail (trusted sources, second-AI checker), which waits for a team member's approval.
// The picture isn't saved. Same switches, sign-in, consent and daily limits as AI answers.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { CONSENT_VERSION } from "./_lib/answer.js";
import { readScreenshot } from "./_lib/extras.js";
import { geminiReady, makeGen } from "./_lib/gemini.js";
import { adminClient, startPost, userFromRequest } from "./_lib/server.js";
import { appBudgetUsd } from "./_lib/budget.js";

export const config = { maxDuration: 60 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (process.env.AI_ANSWERS_ENABLED !== "true") return res.status(503).json({ error: "AI features are turned off right now." });
  const admin = adminClient();
  if (!admin || !geminiReady()) return res.status(503).json({ error: "AI features aren't set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in to check a screenshot." });
  const { data: on } = await admin.rpc("ai_answers_enabled");
  if (on !== true) return res.status(503).json({ error: "AI features are turned off right now." });
  const { data: blocked } = await admin.from("ai_blocked").select("user_id").eq("user_id", user.id).maybeSingle();
  if (blocked) return res.status(403).json({ error: "AI features aren't available on this account." });
  const { data: consent } = await admin.from("ai_consent").select("version").eq("user_id", user.id).maybeSingle();
  if ((consent?.version ?? 0) < CONSENT_VERSION) return res.status(403).json({ error: "consent_needed" });

  const image = typeof req.body?.image === "string" ? req.body.image.replace(/^data:[^,]*,/, "") : "";
  const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType : "";
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image)) return res.status(400).json({ error: "Please choose a picture." });

  const limit = Math.max(0, Number(process.env.AI_DAILY_LIMIT_PER_USER ?? "3")) || 3;
  const { data: ok, error } = await admin.rpc("take_ai_quota", { p_user: user.id, p_user_limit: limit, p_budget_usd: await appBudgetUsd(admin) });
  if (error || ok !== true) return res.status(429).json({ error: "You've reached today's limit for AI features. Try again tomorrow." });
  try {
    const out = await readScreenshot(makeGen(undefined, { retryBudgetMs: 20_000 }), { mimeType, data: image });
    if (out.cost_usd) await admin.rpc("add_ai_spend", { p_cost_usd: out.cost_usd });
    const { cost_usd: _cost, ...body } = out;
    return res.status(200).json(body);
  } catch {
    return res.status(500).json({ error: "The AI couldn't read that picture right now. Please try again later." });
  }
}
