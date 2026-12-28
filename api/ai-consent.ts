// GET  /api/ai-consent
//   Whether the AI features are on for this deployment (no sign-in). Both switches must be on:
//   the Vercel setting AI_ANSWERS_ENABLED=true (per environment, so Preview can be on while
//   Production is off) and the database switch with a passed accuracy test. The app shows every AI
//   feature as "not on yet" unless this says on. Cached for a minute.
//   summaries: the same for Claude's short summaries (CLAUDE_PUBLIC_SUMMARIES, api/_lib/summary.ts).
// POST /api/ai-consent  { agree: true }
//   Records that a signed-in person agreed to send their questions and screenshots to Google's
//   Gemini (Apple guideline 5.1.2(i)). POST { agree: false } withdraws it.
//   With { agree: true, for: "claude", born: "2010-05" } it records the agreement to Claude instead. The
//   birth month is only used to check the person is 13 or older. It is never saved.
// (One file for both because Vercel's free Hobby plan allows at most 12 functions.)
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { CONSENT_VERSION } from "./_lib/answer.js";
import { claudePublicReady } from "./_lib/claude.js";
import { geminiReady } from "./_lib/gemini.js";
import { ageFrom, CLAUDE_CONSENT, MIN_AGE } from "./_lib/summary.js";
import { adminClient, allowCors, startPost, userFromRequest } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "GET") return status(req, res);
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin) return res.status(503).json({ error: "Not set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  if (req.body?.agree === true) {
    const claude = req.body?.for === "claude";
    if (claude) {
      const age = ageFrom(req.body?.born);
      if (age === null) return res.status(400).json({ error: "Please pick the month and type the year you were born, like 2009." });
      if (age < MIN_AGE) return res.status(403).json({ error: "too_young" });
    }
    const version = claude ? CLAUDE_CONSENT : CONSENT_VERSION;
    const { error } = await admin.from("ai_consent")
      .upsert({ user_id: user.id, version, consented_at: new Date().toISOString() });
    if (error) return res.status(500).json({ error: "Couldn't save that. Please try again." });
    return res.status(200).json({ consented: true, version });
  }
  await admin.from("ai_consent").delete().eq("user_id", user.id);
  return res.status(200).json({ consented: false });
}

async function status(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  let on = false;
  let summaries = false;
  if (process.env.AI_ANSWERS_ENABLED === "true" && (geminiReady() || claudePublicReady())) {
    const admin = adminClient();
    if (admin) {
      const { data } = await admin.rpc("ai_answers_enabled");
      on = data === true && geminiReady();
      summaries = data === true && claudePublicReady();
    }
  }
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  return res.status(200).json({ on, summaries });
}
