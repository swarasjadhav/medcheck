// Two jobs in one file, because Vercel's free Hobby plan allows at most 12 functions:
//
// POST /api/check-sources  { claim: string }
//   For everyone: the direct search. Real articles on a claim from MedlinePlus, PubMed, Europe PMC
//   and ClinicalTrials.gov, found by code in those databases themselves. No AI, no sign-in, no
//   rating, no cost. The app shows these first; the AI summary (api/ai-answer.ts) then reads the
//   same studies. Order of checks: api/_lib/answer.ts runSourceSearch. Where it looks: api/_lib/quicklinks.ts.
//
// POST /api/check-sources  { pmids: string[] }
//   For volunteers and the team: looks up up to 8 PubMed IDs and returns each study's title,
//   journal, year and type, so a submitted source is real and correctly described.
//
// Never returns abstracts (they can be copyrighted).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { runSourceSearch } from "./_lib/answer.js";
import { efetch, NLM_CREDIT, pubmedUrl, studyTypeFromPubMed } from "./_lib/pubmed.js";
import { findQuickLinks, type QuickLink } from "./_lib/quicklinks.js";
import { normalizeClaim } from "./_lib/safety.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export const config = { maxDuration: 30 };

// Kept small and per server copy: enough to stop one visitor from using up PubMed's shared limit,
// and to answer the same search again without asking the databases twice. MedlinePlus asks
// callers to cache results for 12 to 24 hours.
const CACHE_MS = 12 * 3_600_000;
const cache = new Map<string, { at: number; links: QuickLink[] }>();
const PER_MINUTE = 20;
const recent = new Map<string, number[]>();

function tooMany(ip: string): boolean {
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 60_000);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > PER_MINUTE;
}

async function searchSources(req: VercelRequest, res: VercelResponse) {
  const ip = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) return res.status(429).json({ error: "Too many searches in a minute. Try again shortly." });
  try {
    const out = await runSourceSearch(req.body?.claim, async (claim) => {
      const key = normalizeClaim(claim);
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.links;
      const links = await findQuickLinks(claim);
      if (links.length) {
        if (cache.size > 2000) cache.clear();
        cache.set(key, { at: Date.now(), links });
      }
      return links;
    });
    return res.status(out.http).json(out.body);
  } catch {
    return res.status(200).json({ status: "links", links: [] });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (typeof req.body?.claim === "string") return searchSources(req, res);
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
