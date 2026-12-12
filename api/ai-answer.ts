// POST /api/ai-answer  { claim: string }
// The AI answer for a search that matched no published claim. Off unless BOTH are true:
//   - Vercel setting AI_ANSWERS_ENABLED=true (a fast off switch, no app update needed), and
//   - the database switch for publishing without a person is on, with an accuracy test recorded
//     (review_settings.ai_auto_publish and accuracy_test_passed_on; see docs/ai-double-check.md).
// Every answer is checked by a second AI. One that passes every check, about a general health
// claim, is published as a claim labeled "Summarized by AI" (the database re-checks every rule in
// auto_publish_ai_draft). Anything else is held as a draft and not shown. Order: api/_lib/answer.ts.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { draftClaim, makeAsk } from "./_lib/agent.js";
import { makeGen } from "./_lib/gemini.js";
import { makeFindSites } from "./_lib/sites.js";
import { CACHE_DAYS, runAnswer, type StoredAnswer } from "./_lib/answer.js";
import { saveAgentDraft } from "./_lib/drafts.js";
import { adminClient, dailyBudgetUsd, startPost, userFromRequest } from "./_lib/server.js";
import { verifyDraft } from "./_lib/verify.js";

export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (process.env.AI_ANSWERS_ENABLED !== "true") return res.status(503).json({ error: "AI answers are turned off right now." });
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(503).json({ error: "AI answers aren't set up yet." });
  const user = await userFromRequest(admin, req);
  const gen = makeGen();
  const limit = Math.max(0, Number(process.env.AI_DAILY_LIMIT_PER_USER ?? "3")) || 3;

  try {
    const out = await runAnswer(req.body?.claim, {
      userId: user?.id ?? null,
      enabled: async () => {
        const { data } = await admin.rpc("ai_answers_enabled");
        return data === true;
      },
      isBlocked: async () => {
        const { data } = await admin.from("ai_blocked").select("user_id").eq("user_id", user!.id).maybeSingle();
        return Boolean(data);
      },
      consentVersion: async () => {
        const { data } = await admin.from("ai_consent").select("version").eq("user_id", user!.id).maybeSingle();
        return data?.version ?? 0;
      },
      cached: async (normalized) => {
        const since = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString();
        const { data } = await admin.from("ai_drafts").select("id, result, created_at")
          .eq("normalized_claim", normalized).gte("created_at", since)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        return data ? { id: data.id, result: data.result as StoredAnswer, created_at: data.created_at } : null;
      },
      takeQuota: async () => {
        const { data, error } = await admin.rpc("take_ai_quota", { p_user: user!.id, p_user_limit: limit, p_budget_usd: dailyBudgetUsd() });
        return !error && data === true;
      },
      draft: (claim) => draftClaim(claim, { ask: makeAsk(gen), findSites: makeFindSites(gen) }),
      verify: (claim, d) => verifyDraft(claim, d, { gen }),
      addSpend: async (usd) => { await admin.rpc("add_ai_spend", { p_cost_usd: usd }); },
      record: async (claim, normalized, stored, cost) => {
        const { data } = await admin.from("ai_drafts")
          .insert({ user_id: user!.id, claim_text: claim, normalized_claim: normalized, result: stored, est_cost_usd: cost })
          .select("id").single();
        return data?.id ?? null;
      },
      // Published only if the database agrees (switch on, accuracy test recorded, general claim,
      // checker passed). Otherwise it's held as a draft and not shown.
      saveDraft: async (claim, d, check) => {
        const saved = await saveAgentDraft(admin, claim, d, check, { autoPublish: true });
        return saved.published === "yes_without_person" ? saved.claimId : null;
      },
      sendToTeam: async (claim) => { await admin.from("claim_requests").insert({ user_id: user!.id, claim_text: claim }); },
    });
    return res.status(out.http).json(out.body);
  } catch {
    return res.status(500).json({ error: "The AI couldn't answer right now. Please try again later." });
  }
}
