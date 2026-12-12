// POST /api/check-sources  { pmids: string[] }
// For volunteers and the team: looks up up to 8 PubMed IDs and returns each study's title,
// journal, year and type, so a submitted source is real and correctly described.
// Never returns abstracts (they can be copyrighted).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { efetch, NLM_CREDIT, pubmedUrl, studyTypeFromPubMed } from "./_lib/pubmed.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  const admin = adminClient();
  if (!admin) return res.status(503).json({ error: "Not set up yet." });
  const user = await userFromRequest(admin, req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  const { data: vol } = await admin.from("volunteers").select("status").eq("user_id", user.id).maybeSingle();
  if (vol?.status !== "active" && !(await isTeamMember(admin, user.id))) {
    return res.status(403).json({ error: "Only active volunteers and the team can check sources." });
  }
  const asked: string[] = Array.isArray(req.body?.pmids) ? req.body.pmids.map((p: unknown) => String(p).trim()) : [];
  const pmids = [...new Set(asked.filter((p) => /^\d{1,9}$/.test(p)))].slice(0, 8);
  if (pmids.length === 0) return res.status(400).json({ error: "Add at least one PubMed ID (the number in the PubMed link)." });
  try {
    const records = await efetch(pmids);
    const found = new Map(records.map((r) => [r.pmid, r]));
    return res.status(200).json({
      credit: NLM_CREDIT,
      results: pmids.map((pmid) => {
        const r = found.get(pmid);
        return r
          ? { pmid, found: true, title: r.title, journal: r.journal, year: r.year, study_type: studyTypeFromPubMed(r.publicationTypes), url: pubmedUrl(pmid) }
          : { pmid, found: false };
      }),
    });
  } catch {
    return res.status(502).json({ error: "Couldn't reach PubMed. Please try again in a minute." });
  }
}
