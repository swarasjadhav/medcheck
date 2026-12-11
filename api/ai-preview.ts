// POST /api/ai-preview  { claim: string }
// A signed-in person asks the AI about a claim the team hasn't covered yet. Checks, in order:
// the off switch, who is asking, blocked accounts, consent, the safety gate, a 30-day cache and
// the daily limits, all before any AI call. The answer is private to the person, always labeled,
// and never published. Treatment, medicine and dose claims go to the team instead.
//
// Vercel settings: AI_PREVIEW_ENABLED=true to turn on (anything else = off), ANTHROPIC_API_KEY,
// AI_DAILY_BUDGET_USD, AI_DAILY_LIMIT_PER_USER, plus the Supabase and NCBI settings.
import Anthropic from "@anthropic-ai/sdk";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { draftClaim, makeAsk } from "./_lib/agent.js";
import { NLM_CREDIT } from "./_lib/pubmed.js";
import { gate, normalizeClaim } from "./_lib/safety.js";
import { adminClient, dailyBudgetUsd, startPost, userFromRequest } from "./_lib/server.js";

export const config = { maxDuration: 120 };
export const AI_LABEL = "AI draft, not checked by a person";
const CONSENT_VERSION = 1;
const TO_TEAM = "We've sent this claim to the MedCheck team to research. It won't get an AI draft.";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  // 0. Off switch: change it in Vercel and the AI stops right away, no app update needed.
  if (process.env.AI_PREVIEW_ENABLED !== "true") return res.status(503).json({ error: "AI drafts are turned off right now." });
  const admin = adminClient();
  if (!admin || !process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: "AI drafts aren't set up yet." });

  // 1. Who is asking, and are they allowed to use the AI?
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  const { data: blocked } = await admin.from("ai_blocked").select("user_id").eq("user_id", user.id).maybeSingle();
  if (blocked) return res.status(403).json({ error: "AI drafts aren't available on this account." });

  // 2. Did they agree to send the claim text to Anthropic's Claude? (Apple guideline 5.1.2(i))
  const { data: consent } = await admin.from("ai_consent").select("version").eq("user_id", user.id).maybeSingle();
  if (!consent || consent.version < CONSENT_VERSION) return res.status(403).json({ error: "consent_needed" });

  // 3. Safety gate, plain code, before any AI call.
  const g = gate(req.body?.claim);
  if (!g.ok) return res.status(200).json({ status: g.kind, message: g.message });

  // 4. Same claim in the last 30 days? Reuse that answer for free.
  const normalized = normalizeClaim(g.text);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: cached } = await admin.from("ai_drafts").select("id, result")
    .eq("normalized_claim", normalized).eq("result->>status", "ai_draft")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (cached) return res.status(200).json(publicView(cached.id, cached.result));

  // 5. Per-person and whole-app daily limits, in one database call.
  const limit = Math.max(0, Number(process.env.AI_DAILY_LIMIT_PER_USER ?? "5")) || 5;
  const { data: allowed, error: qErr } = await admin.rpc("take_ai_quota", {
    p_user: user.id, p_user_limit: limit, p_budget_usd: dailyBudgetUsd(),
  });
  if (qErr) return res.status(500).json({ error: "Try again later." });
  if (!allowed) return res.status(429).json({ error: "You've reached today's limit. Try again tomorrow." });

  // 6. Run the agent and keep a record. Nothing here is published.
  const draft = await draftClaim(g.text, { ask: makeAsk(new Anthropic()) });
  await admin.rpc("add_ai_spend", { p_cost_usd: draft.cost_usd });
  const { data: saved } = await admin.from("ai_drafts")
    .insert({ user_id: user.id, claim_text: g.text, normalized_claim: normalized, result: draft, est_cost_usd: draft.cost_usd })
    .select("id").single();

  // 7. Only drafts that passed every code check are shown, privately, with their label.
  //    (The Opus checker isn't run here, to keep each preview cheap. Previews are never published.)
  if (draft.status !== "ai_draft") {
    await admin.from("claim_requests").insert({ user_id: user.id, claim_text: g.text });
    return res.status(200).json({ status: "sent_to_team", message: TO_TEAM });
  }
  return res.status(200).json(publicView(saved?.id ?? null, draft));
}

// What the app gets: our own summary with study links. Never the abstracts.
function publicView(id: string | null, d: any) {
  return {
    id, status: "ai_draft", label: AI_LABEL, credit: NLM_CREDIT,
    rating: d.rating, short: d.short, sentences: d.sentences, limitations: d.limitations,
    would_change: d.would_change, sources: d.sources, trace: d.trace,
  };
}
