// GET /api/ai-rewrite?kind=simple&claim=<claim id>
// GET /api/ai-rewrite?kind=translate&lang=es&claim=<claim id>
// GET /api/ai-rewrite?kind=simple&answer=<AI answer id>
// Simpler words, or another language, for text MedCheck already shows. The server loads the text
// itself (a published claim, or an AI answer that passed its checks), so this can't be used to
// rewrite anything else. A second model checks every block; anything not clearly the same meaning
// stays in English. Spanish that a person on the team has checked is used first, with no AI.
// Public and cached by Vercel for 30 days, so each claim is rewritten about once a month at most.
// Counts toward the app's daily AI budget (AI_DAILY_BUDGET_USD).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isShowable, type StoredAnswer } from "./_lib/answer.js";
import { CHECKED_TRANSLATION_LABEL, LANGUAGES, answerBlocks, claimBlocks, rewriteBlocks, type Block, type RewriteKind } from "./_lib/extras.js";
import { makeGen } from "./_lib/gemini.js";
import { adminClient, allowCors, dailyBudgetUsd } from "./_lib/server.js";

export const config = { maxDuration: 60 };
const ALLOWED = new Set(["kind", "lang", "claim", "answer"]);
const CACHE_OK = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const q = req.query as Record<string, string | string[]>;
  // Strict: unknown or repeated parameters would only skip Vercel's cache.
  if (Object.keys(q).some((k) => !ALLOWED.has(k) || Array.isArray(q[k]))) return res.status(400).json({ error: "Unknown parameter." });
  const kindName = q.kind as string;
  const lang = (q.lang as string | undefined) ?? "";
  const claimId = q.claim as string | undefined;
  const answerId = q.answer as string | undefined;
  let kind: RewriteKind;
  if (kindName === "simple" && !lang) kind = { kind: "simple" };
  else if (kindName === "translate" && LANGUAGES[lang]) kind = { kind: "translate", lang };
  else return res.status(400).json({ error: "Unknown kind or language." });
  if (Boolean(claimId) === Boolean(answerId)) return res.status(400).json({ error: "Give a claim or an answer." });
  if (claimId && !/^[a-z0-9-]{1,120}$/.test(claimId)) return res.status(400).json({ error: "Unknown claim." });
  if (answerId && !/^[0-9a-f-]{36}$/i.test(answerId)) return res.status(400).json({ error: "Unknown answer." });

  if (process.env.AI_ANSWERS_ENABLED !== "true") return res.status(503).json({ error: "AI features are turned off right now." });
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(503).json({ error: "AI features aren't set up yet." });

  let blocks: Block[] = [];
  if (claimId) {
    if (kind.kind === "translate" && kind.lang === "es") {
      const { data: t } = await admin.from("claim_translations").select("claim, short, explanation, limitations, would_change, caution")
        .eq("claim_id", claimId).eq("lang", "es").eq("human_checked", true).maybeSingle();
      if (t) {
        res.setHeader("Cache-Control", CACHE_OK);
        return res.status(200).json({ label: CHECKED_TRANSLATION_LABEL, lang: "es", blocks: claimBlocks(t).map((b) => ({ ...b, ai: false, checked: true })), kept_original: 0 });
      }
    }
    const { data: c } = await admin.from("claims").select("claim, short, explanation, limitations, would_change, caution")
      .eq("id", claimId).eq("status", "published").maybeSingle();
    if (!c) return res.status(404).json({ error: "Unknown claim." });
    blocks = claimBlocks(c);
  } else {
    const { data: d } = await admin.from("ai_drafts").select("result").eq("id", answerId!).maybeSingle();
    if (!d || !isShowable(d.result as StoredAnswer)) return res.status(404).json({ error: "Unknown answer." });
    blocks = answerBlocks(d.result as StoredAnswer);
  }
  if (!blocks.length) return res.status(404).json({ error: "Nothing to rewrite." });

  const { data: ok, error } = await admin.rpc("take_ai_quota", { p_user: null, p_user_limit: 0, p_budget_usd: dailyBudgetUsd() });
  if (error || ok !== true) return res.status(429).json({ error: "MedCheck has used today's AI budget. Please try again tomorrow." });
  try {
    const out = await rewriteBlocks(makeGen(undefined, { retryBudgetMs: 20_000 }), blocks, kind);
    if (out.cost_usd) await admin.rpc("add_ai_spend", { p_cost_usd: out.cost_usd });
    const { cost_usd: _cost, ...body } = out;
    // Only a real rewrite is cached for a month; if the AI failed, try again later.
    res.setHeader("Cache-Control", body.kept_original < blocks.length ? CACHE_OK : "no-store");
    return res.status(200).json(body);
  } catch {
    return res.status(500).json({ error: "The AI couldn't do that right now. Please try again later." });
  }
}
