// POST /api/ai-consent  { agree: true }
// Records that a signed-in person agreed to send their questions and screenshots to Google's Gemini
// (Apple guideline 5.1.2(i)). POST { agree: false } withdraws it.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { CONSENT_VERSION } from "./_lib/answer.js";
import { adminClient, startPost, userFromRequest } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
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
