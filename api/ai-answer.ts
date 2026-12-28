// POST /api/ai-answer  { claim: string, quick?: true }
// quick: true is the instant first answer: links to what MedlinePlus and PubMed have on the claim,
// no AI and no rating, shown in a few seconds while the full draft below runs (api/_lib/quicklinks.ts).
// summary: true is the short summary by Claude (api/_lib/summary.ts), with its own switch,
// CLAUDE_PUBLIC_SUMMARIES. While that is on, everything else in this file is off.
// The AI answer for a search that matched no published claim. Off unless BOTH are true:
//   - Vercel setting AI_ANSWERS_ENABLED=true (a fast off switch, no app update needed), and
//   - the database AI switch is on, with a passed safety test recorded (review_settings.ai_auto_publish,
//     an older name: code no longer publishes anything with it, and accuracy_test_passed_on;
//     see docs/ai-double-check.md).
// Every answer is checked by a second AI and saved as a draft for the team. No AI rating is shown:
// a draft appears in the claims list only after a team member approves it. Order: api/_lib/answer.ts.
import { createHash } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { appBudgetUsd } from "./_lib/budget.js";
import { oneAtATime } from "./_lib/once.js";
import { costUsd, makeAsk } from "./_lib/agent.js";
import { draftFromEvidence } from "./_lib/evidence-draft.js";
import { getEvidence, publicEvidence, type PublicEvidence } from "./_lib/evidence.js";
import { runDigest } from "./_lib/digest.js";
import { oneAtATime } from "./_lib/once.js";
import { questionKey } from "./_lib/same-question.js";
import { geminiCostUsd, geminiReady, makeGen } from "./_lib/gemini.js";
import { CLAUDE_CHECKER_MODEL, CLAUDE_DRAFT_MODEL, claudePublicReady, makeClaudeGen } from "./_lib/claude.js";
import { runSummary } from "./_lib/summary.js";
import { requestOnce, savedSummary, saveSummary } from "./_lib/summary-store.js";
import { makeFindSites } from "./_lib/sites.js";
import { CACHE_DAYS, runAnswer, runQuick, type StoredAnswer } from "./_lib/answer.js";
import { linksFrom, quickSearch, sourcesFrom } from "./_lib/quicklinks.js";
import { lastWebSearchOk, makeWebSearch, makeWebSiteSearch } from "./_lib/websearch.js";
import { autoPublish, saveAgentDraft, searchAutoPublishOn } from "./_lib/drafts.js";
import { adminClient, startPost, userFromRequest } from "./_lib/server.js";
import { appBudgetUsd } from "./_lib/budget.js";
import { verifyDraft } from "./_lib/verify.js";

export const config = { maxDuration: 300 };

// The source digest is the same for everyone who searches the same words, and holds nothing
// personal, so a copy of this server function reuses it for 12 hours instead of paying again.
const digestCache = new Map<string, { at: number; body: Record<string, unknown> }>();
const DIGEST_CACHE_MS = 12 * 3_600_000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (process.env.AI_ANSWERS_ENABLED !== "true") return res.status(503).json({ error: "AI answers are turned off right now." });
  const admin = adminClient();
  const summary = req.body?.summary === true;
  if (!admin || !(summary ? claudePublicReady() : geminiReady())) return res.status(503).json({ error: "AI answers aren't set up yet." });
  const user = await userFromRequest(admin, req);
  const limit = Math.max(0, Number(process.env.AI_DAILY_LIMIT_PER_USER ?? "3")) || 3;

  const checks = {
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
  };
  if (summary) {
    const claude = makeClaudeGen(claudePublicReady());
    const perDay = Math.max(1, Math.floor(Number(process.env.CLAUDE_SUMMARIES_PER_DAY)) || 10);
    try {
      const work = () => runSummary(req.body?.claim, {
        ...checks,
        saved: (key) => savedSummary(admin, key),
        // The same quick search as the list of articles on the page. No AI picks the words.
        collect: async (claim) => { const e = await quickSearch(claim); return e.complete ? sourcesFrom(e) : null; },
        takeQuota: async () => {
          const { data, error } = await admin.rpc("take_ai_quota", { p_user: user!.id, p_user_limit: perDay, p_budget_usd: await appBudgetUsd(admin) });
          return !error && data === true;
        },
        write: makeAsk(claude, CLAUDE_DRAFT_MODEL, "low"),
        check: makeAsk(claude, CLAUDE_CHECKER_MODEL),
        cost: (step, u) => geminiCostUsd(step === "write" ? CLAUDE_DRAFT_MODEL : CLAUDE_CHECKER_MODEL, { input: u.input_tokens, output: u.output_tokens }),
        addSpend: async (usd) => { await admin.rpc("add_ai_spend", { p_cost_usd: usd }); },
        save: (claim, key, s, cost) => saveSummary(admin, claim, key, s, cost),
        sendToTeam: (claim) => requestOnce(admin, claim),
      });
      // People who ask the same thing at once take turns, so the second one gets the first one's saved
      // summary. The key is scrambled (a hash), because the words can be about the person asking.
      const words = user && typeof req.body?.claim === "string" ? questionKey(req.body.claim) : "";
      const out = words ? await oneAtATime(admin, `summary:${createHash("sha256").update(words).digest("hex")}`, work) : await work();
      return res.status(out.http).json(out.body);
    } catch {
      return res.status(500).json({ error: "The summary didn't work this time. The sources are still here to read." });
    }
  }

  const gen = makeGen();
  // One answer per request: the summary's names step and its AI call share it.
  let budget: Promise<boolean> | null = null;
  const budgetOk = () => (budget ??= (async () => {
    const { data, error } = await admin.rpc("take_ai_quota", { p_user: null, p_user_limit: 0, p_budget_usd: await appBudgetUsd(admin) });
    return !error && data === true;
  })());
  const addSpend = async (usd: number) => { await admin.rpc("add_ai_spend", { p_cost_usd: usd }); };
  if (req.body?.digest === true) {
    let found: PublicEvidence | null = null;
    // Every source code found, each summarized by the AI from its own text, plus an overall summary.
    // One AI call. It counts toward the app's daily AI budget, not the person's daily AI answers.
    try {
      const out = await runDigest(req.body?.claim, {
        ...checks,
        // Code searches; when the databases have little, trusted health websites too (TAVILY_API_KEY).
        collect: async (claim) => {
          const e = await getEvidence(claim, { admin, ask: (await budgetOk()) ? makeAsk(gen) : null, addSpend });
          found = publicEvidence(e);
          return sourcesFrom(e);
        },
        research: () => found,
        webSearched: () => Boolean(makeWebSearch()) && lastWebSearchOk(),
        budgetOk,
        ask: makeAsk(gen),
        cached: (claim) => {
          const hit = digestCache.get(questionKey(claim));
          return hit && Date.now() - hit.at < DIGEST_CACHE_MS ? hit.body : null;
        },
        remember: (claim, body) => {
          if (digestCache.size > 1000) digestCache.clear();
          digestCache.set(questionKey(claim), { at: Date.now(), body });
        },
        cost: (u) => costUsd({ input: u.input_tokens, output: u.output_tokens }),
        addSpend,
      });
      return res.status(out.http).json(out.body);
    } catch {
      return res.status(500).json({ error: "The AI couldn't summarize the sources right now. Please try again later." });
    }
  }
  if (req.body?.quick === true) {
    try {
      const out = await runQuick(req.body?.claim, { ...checks, links: async (claim) => { const e = await quickSearch(claim); return { links: linksFrom(e), research: publicEvidence(e) }; } });
      return res.status(out.http).json(out.body);
    } catch {
      return res.status(200).json({ status: "links", links: [] });
    }
  }

  const web = makeWebSearch();
  try {
    const answer = () => runAnswer(req.body?.claim, {
      ...checks,
      // On unless set to "false": a checked AI summary is shown at once, labeled as not yet reviewed.
      showNow: process.env.AI_SHOW_ANSWERS_NOW !== "false",
      cached: async (normalized) => {
        const since = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString();
        const { data } = await admin.from("ai_drafts").select("id, result, created_at")
          .eq("normalized_claim", normalized).gte("created_at", since)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        return data ? { id: data.id, result: data.result as StoredAnswer, created_at: data.created_at } : null;
      },
      takeQuota: async () => {
        const { data, error } = await admin.rpc("take_ai_quota", { p_user: user!.id, p_user_limit: limit, p_budget_usd: await appBudgetUsd(admin) });
        return !error && data === true;
      },
      prepare: async (claim) => publicEvidence(await getEvidence(claim, { admin, ask: (await budgetOk()) ? makeAsk(gen) : null, addSpend })),
      draft: (claim) => draftFromEvidence(claim, { gen, admin, findSites: makeFindSites(null, { webSearch: web ? makeWebSiteSearch(web) : null }) }),
      verify: (claim, d) => verifyDraft(claim, d, { gen }),
      addSpend,
      record: async (claim, normalized, stored, cost) => {
        const { data } = await admin.from("ai_drafts")
          .insert({ user_id: user!.id, claim_text: claim, normalized_claim: normalized, result: stored, est_cost_usd: cost })
          .select("id").single();
        return data?.id ?? null;
      },
      // Added to MedCheck at once when it passed every check and both switches allow it.
      saveDraft: async (claim, d, check) => {
        const saved = await saveAgentDraft(admin, claim, d, check, { startedBy: "a person's AI search" });
        const published = check.pass && searchAutoPublishOn() ? await autoPublish(admin, saved.draftId) : false;
        return { claimId: saved.claimId, published };
      },
      sendToTeam: async (claim) => { await admin.from("claim_requests").insert({ user_id: user!.id, claim_text: claim }); },
    });
    // Two people asking the same thing at once: the second waits and gets the first one's answer.
    const out = user && typeof req.body?.claim === "string" ? await oneAtATime(admin, `answer:${questionKey(req.body.claim)}`, answer) : await answer();
    return res.status(out.http).json(out.body);
  } catch {
    return res.status(500).json({ error: "The AI couldn't answer right now. Please try again later." });
  }
}
