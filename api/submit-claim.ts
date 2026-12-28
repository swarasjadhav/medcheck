// POST /api/submit-claim  { name, school?, claim, rating, note?, links: string[] }
// "Add a claim", for anyone signed in. Every check is in api/_lib/submission.ts. No AI is used, so it
// works while the AI features are off. The claim is saved as a draft (origin "request") on the team's
// Review list. Nobody else sees it until a team member writes the answer and approves it.
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isKnown, knownClaims } from "./_lib/dedupe.js";
import { freeClaimId } from "./_lib/drafts.js";
import { efetch } from "./_lib/pubmed.js";
import { adminClient, startPost, userFromRequest } from "./_lib/server.js";
import { readPage, siteFor } from "./_lib/sites.js";
import { lookUpSources, PER_DAY, precheck, submissionContent } from "./_lib/submission.js";

export const config = { maxDuration: 60 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin) return res.status(503).json({ error: "Adding claims isn't set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in to add a claim." });
  const { data: blocked } = await admin.from("ai_blocked").select("user_id").eq("user_id", user.id).maybeSingle();
  if (blocked) return res.status(403).json({ error: "This account can't add claims." });

  const pre = precheck(req.body ?? {});
  if (!pre.ok) return res.status(200).json({ status: "fix", errors: pre.errors });

  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error: countError } = await admin.from("claim_drafts").select("id", { count: "exact", head: true })
    .eq("origin", "request").eq("created_by", user.id).gte("created_at", since);
  if (countError) return res.status(500).json({ error: "Couldn't send your claim. Please try again." });
  if ((count ?? 0) >= PER_DAY) return res.status(429).json({ error: `You can add ${PER_DAY} claims a day. Please come back tomorrow.` });
  if (isKnown(await knownClaims(admin), pre.sub.claim)) {
    return res.status(200).json({ status: "fix", errors: { claim: "MedCheck already has this claim, or our team is working on it." } });
  }

  let found;
  try {
    found = await lookUpSources(pre.sub, { pubmed: efetch, readPage: async (url) => (siteFor(url) ? readPage(url) : null) });
  } catch {
    return res.status(502).json({ error: "PubMed didn't answer, so we couldn't check your study. Please try again in a minute." });
  }
  if (found.error) return res.status(200).json({ status: "fix", errors: { links: found.error } });

  const claimId = await freeClaimId(admin, pre.sub.claim);
  const { error } = await admin.from("claim_drafts").insert({
    claim_id: claimId, content: submissionContent(pre.sub, found.sources), origin: "request", status: "in_review", created_by: user.id,
  });
  if (error) return res.status(500).json({ error: "Couldn't send your claim. Please try again." });
  return res.status(200).json({ status: "in_review", claim_id: claimId });
}
