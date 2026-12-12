// GET /api/claim-of-the-day: one published claim a day, for the home screen widget.
// Public and free: it only reads published claims (no AI). Cached by Vercel for an hour.
// Falls back to the 20 claims built into the app if the database isn't set up or can't be reached.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { TOPICS } from "../src/topics-data.js";
import { pickClaimOfDay, widgetView, type DailyClaim } from "./_lib/daily.js";
import { adminClient } from "./_lib/server.js";

const SITE = process.env.VITE_SITE_URL || "https://medcheck-steel.vercel.app";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const now = new Date();
  let claims: DailyClaim[] = [];
  const admin = adminClient();
  if (admin) {
    const { data } = await admin.from("claims").select("id, claim, verdict, short, checked_by").eq("status", "published");
    claims = (data ?? []) as DailyClaim[];
  }
  if (!claims.length) {
    claims = (TOPICS as { id: string; claim: string; verdict: string; short: string }[])
      .map((t) => ({ id: t.id, claim: t.claim, verdict: t.verdict, short: t.short, checked_by: "team" }));
  }
  const pick = pickClaimOfDay(claims, now);
  if (!pick) return res.status(404).json({ error: "No claims yet." });
  res.setHeader("Cache-Control", "public, max-age=1800, s-maxage=3600");
  res.setHeader("Access-Control-Allow-Origin", "*");
  return res.status(200).json(widgetView(pick, SITE, now));
}
