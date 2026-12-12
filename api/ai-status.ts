// GET /api/ai-status: whether the AI features are on for this deployment. Both switches must be on:
// the Vercel setting AI_ANSWERS_ENABLED=true (per environment, so Preview can be on while
// Production is off) and the database switch with a passed accuracy test. The app hides every AI
// button unless this says on. Cached for a minute.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { adminClient, allowCors } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  let on = false;
  if (process.env.AI_ANSWERS_ENABLED === "true" && process.env.GEMINI_API_KEY) {
    const admin = adminClient();
    if (admin) {
      const { data } = await admin.rpc("ai_answers_enabled");
      on = data === true;
    }
  }
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  return res.status(200).json({ on });
}
