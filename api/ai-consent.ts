// GET  /api/ai-consent
//   Whether the AI features are on for this deployment (no sign-in). Both switches must be on:
//   the Vercel setting AI_ANSWERS_ENABLED=true (per environment, so Preview can be on while
//   Production is off) and the database switch with a passed accuracy test. The app shows every AI
//   feature as "not on yet" unless this says on. Cached for a minute.
// POST /api/ai-consent  { agree: true }
//   Records that a signed-in person agreed to send their questions and screenshots to Google's
//   Gemini (Apple guideline 5.1.2(i)). POST { agree: false } withdraws it.
// (One file for both because Vercel's free Hobby plan allows at most 12 functions.)
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { CONSENT_VERSION } from "./_lib/answer.js";
import { geminiReady } from "./_lib/gemini.js";
import { adminClient, allowCors, startPost, userFromRequest } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "GET") return status(req, res);
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin) return res.status(503).json({ error: "Not set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  if (req.body?.agree === true) {
    const { error } = await admin.from("ai_consent")
      .upsert({ user_id: user.id, version: CONSENT_VERSION, consented_at: new Date().toISOString() });
    if (error) return res.status(500).json({ error: "Couldn't save that. Please try again." });
    return res.status(200).json({ consented: true, version: CONSENT_VERSION });
  }
  await admin.from("ai_consent").delete().eq("user_id", user.id);
  return res.status(200).json({ consented: false });
}

async function status(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  let on = false;
  if (process.env.AI_ANSWERS_ENABLED === "true" && geminiReady()) {
    const admin = adminClient();
    if (admin) {
      const { data } = await admin.rpc("ai_answers_enabled");
      on = data === true;
    }
  }
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  return res.status(200).json({ on });
}
