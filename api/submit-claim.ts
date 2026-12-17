// POST /api/submit-claim  { claim, summary, url, rating }
// "Add a claim you saw online", for anyone signed in. Every rule is in api/_lib/submission.ts.
// Same switches, sign-in, consent, per-person daily limit and daily budget as the other AI features.
// What the person sent is kept only as a draft or a request for the team, never published as written.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { draftClaim, readers } from "./_lib/agent.js";
import { findDirectEvidence } from "./_lib/quicklinks.js";
import { CONSENT_VERSION } from "./_lib/answer.js";
import { autoPublish, saveAgentDraft, searchAutoPublishOn } from "./_lib/drafts.js";
import { isKnown, knownClaims } from "./_lib/dedupe.js";
import { makeGen } from "./_lib/gemini.js";
import { adminClient, dailyBudgetUsd, startPost, userFromRequest } from "./_lib/server.js";
import { makeFindSites, MAX_SITE_PAGES, readPage } from "./_lib/sites.js";
import { checkSubmission, precheck } from "./_lib/submission.js";
import { verifyDraft } from "./_lib/verify.js";

export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (process.env.AI_ANSWERS_ENABLED !== "true") return res.status(503).json({ error: "AI features are turned off right now." });
  const admin = adminClient();
  if (!admin || !process.env.GEMINI_API_KEY) return res.status(503).json({ error: "AI features aren't set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in to add a claim." });
  const { data: on } = await admin.rpc("ai_answers_enabled");
  if (on !== true) return res.status(503).json({ error: "AI features are turned off right now." });
  const { data: blocked } = await admin.from("ai_blocked").select("user_id").eq("user_id", user.id).maybeSingle();
  if (blocked) return res.status(403).json({ error: "AI features aren't available on this account." });
  const { data: consent } = await admin.from("ai_consent").select("version").eq("user_id", user.id).maybeSingle();
  if ((consent?.version ?? 0) < CONSENT_VERSION) return res.status(403).json({ error: "consent_needed" });

  const pre = precheck(req.body ?? {});
  if (!pre.ok) {
    if (pre.status === "team_only") await admin.from("claim_requests").insert({ user_id: user.id, claim_text: String(req.body?.claim ?? "").slice(0, 200) });
    return res.status(200).json({ status: pre.status, problems: pre.problems });
  }

  if (isKnown(await knownClaims(admin), pre.sub.claim)) {
    return res.status(200).json({ status: "not_accepted", problems: ["MedCheck already has this claim, or our team is working on it. Try searching for it."] });
  }

  // Counts as one of the person's daily AI uses, so one account can't flood the app.
  const limit = Math.max(0, Number(process.env.AI_DAILY_LIMIT_PER_USER ?? "3")) || 3;
  const { data: ok, error } = await admin.rpc("take_ai_quota", { p_user: user.id, p_user_limit: limit, p_budget_usd: dailyBudgetUsd() });
  if (error || ok !== true) return res.status(429).json({ error: "You've reached today's limit for AI features. Try again tomorrow." });

  const gen = makeGen();
  const findSites = makeFindSites(null);
  try {
    const out = await checkSubmission(pre.sub, {
      gen,
      readPage: (url) => readPage(url),
      draft: (claim, extra) => draftClaim(claim, {
        ...readers(gen), findDirect: (c) => findDirectEvidence(c), codeSearchOnly: true,
        findSites: async (c, topic) => {
          const found = await findSites(c, topic);
          const pages = [extra, ...found.pages.filter((p) => p.url !== extra.url)].slice(0, MAX_SITE_PAGES).map((p, i) => ({ ...p, id: `S${i + 1}` }));
          return { pages, cost_usd: found.cost_usd };
        },
      }),
      verify: (claim, d) => verifyDraft(claim, d, { gen }),
      save: async (claim, d, check, note) => {
        const saved = await saveAgentDraft(admin, claim, d, check, { createdBy: user.id, startedBy: note });
        const published = check.pass && searchAutoPublishOn() ? await autoPublish(admin, saved.draftId) : false;
        return { claimId: saved.claimId, published };
      },
    });
    if (out.cost_usd) await admin.rpc("add_ai_spend", { p_cost_usd: out.cost_usd });
    // "held" tells the person we kept it for the team, so it goes on the team's Requests list too.
    if (out.status === "team_only" || out.status === "held") await admin.from("claim_requests").insert({ user_id: user.id, claim_text: pre.sub.claim });
    const { cost_usd: _cost, ...body } = out;
    return res.status(200).json(body);
  } catch {
    return res.status(500).json({ error: "The AI couldn't check this right now. Please try again later." });
  }
}
