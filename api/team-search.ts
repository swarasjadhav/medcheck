// POST /api/team-search  { topic: string[], outcome: string[] }
// Team only. Searches PubMed with the same filters the agent uses. Abstracts are returned for the
// team to read; the public app never shows them (NLM terms: link out instead of republishing).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { findEvidence, NLM_CREDIT, pubmedUrl, studyTypeFromPubMed } from "./_lib/pubmed.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin) return res.status(500).json({ error: "Not set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user || !(await isTeamMember(admin, user.id))) return res.status(403).json({ error: "Team only." });
  try {
    const records = await findEvidence(req.body?.topic, req.body?.outcome);
    return res.status(200).json({
      credit: NLM_CREDIT,
      results: records.map((r) => ({ ...r, url: pubmedUrl(r.pmid), study_type: studyTypeFromPubMed(r.publicationTypes) })),
    });
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : "Search failed" });
  }
}
