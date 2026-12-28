// Four jobs in one file, because Vercel's free Hobby plan allows at most 12 functions:
//
// POST /api/check-sources  { claim: string }
//   For everyone: the direct search. Real articles on a claim from MedlinePlus, PubMed, Europe PMC
//   and ClinicalTrials.gov, found by code in those databases themselves. No AI, no sign-in, no
//   rating, no cost. The app shows these first; the AI summary (api/ai-answer.ts) then reads the
//   same studies. Order of checks: api/_lib/answer.ts runSourceSearch. Where it looks: api/_lib/quicklinks.ts.
//
// POST /api/check-sources  { pmids: string[] }
//   For volunteers and the team: looks up up to 8 PubMed IDs and returns each study's title,
//   journal, year and type, and whether it was withdrawn, so a source is real and correctly described.
//
// POST /api/check-sources  { studies: claimId }
//   For everyone: the facts "Explain this study" uses, for each PubMed study a published claim cites.
//   Only a claim's own sources can be asked for, and it sends a sentence or two as a quote. No AI.
//
// POST /api/check-sources  { evidence: claimId }
//   For everyone: the search, the reasons and the history behind a published claim.
//
// Never returns abstracts (they can be copyrighted). The direct search quotes at most one short sentence
// from each of up to 4 studies, next to its link (api/_lib/key-findings.ts).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { runSourceSearch, type Found } from "./_lib/answer.js";
import { efetch, isRetracted, NLM_CREDIT, pubmedUrl, studyTypeFromPubMed } from "./_lib/pubmed.js";
import { claimEvidence } from "./_lib/claim-evidence.js";
import { publicEvidence } from "./_lib/evidence.js";
import { keyFindings } from "./_lib/key-findings.js";
import { linksFrom, quickSearch } from "./_lib/quicklinks.js";
import { shared } from "./_lib/once.js";
import { studyCard, type StudyCard } from "./_lib/study.js";
import { questionKey } from "./_lib/same-question.js";
import { adminClient, isTeamMember, startPost, userFromRequest } from "./_lib/server.js";

export const config = { maxDuration: 30 };

// Kept small and per server copy: enough to stop one visitor from using up PubMed's shared limit,
// and to answer the same search again without asking the databases twice. MedlinePlus asks
// callers to cache results for 12 to 24 hours.
const CACHE_MS = 12 * 3_600_000;
const cache = new Map<string, { at: number; found: Found }>();
const PER_MINUTE = 20;
const recent = new Map<string, number[]>();

// Kept in the database too (research_records, migration 0013), so another copy of the server, or the
// same one after a restart, finds it. A question about someone ("my son...") is never written down.
const ABOUT_SOMEONE = /\b(i|i'm|i’m|i've|i’ve|me|my|mine|we|our|he|she|his|her)\b|@|\d{5,}/i;
const listKey = (key: string) => `list:${key}`.slice(0, 300);
type Admin = NonNullable<ReturnType<typeof adminClient>>;
async function savedList(admin: Admin, key: string): Promise<{ at: number; found: Found } | null> {
  const { data } = await admin.from("research_records").select("evidence, searched_at").eq("normalized_claim", listKey(key)).maybeSingle();
  const at = Date.parse(data?.searched_at ?? "");
  return data && Date.now() - at < CACHE_MS ? { at, found: data.evidence as Found } : null;
}
async function saveList(admin: Admin, key: string, claim: string, found: Found) {
  if (ABOUT_SOMEONE.test(claim)) return;
  await admin.from("research_records").upsert({ normalized_claim: listKey(key), claim_text: claim.slice(0, 300), evidence: found, searched_at: found.research.searched_at }, { onConflict: "normalized_claim" });
}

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
      const key = questionKey(claim);
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.found;
      return shared(key, async () => {
        const admin = adminClient();
        const saved = admin ? await savedList(admin, key) : null;
        const found = saved?.found ?? await (async () => { const e = await quickSearch(claim); return { links: linksFrom(e), research: publicEvidence(e), findings: keyFindings(e) }; })();
        // A search that didn't finish is never kept: the next person gets a fresh try.
        if (found.links.length && found.research.complete) {
          if (cache.size > 2000) cache.clear();
          cache.set(key, { at: saved?.at ?? Date.now(), found });
          if (admin && !saved) await saveList(admin, key, claim, found);
        }
        return found;
      });
    });
    return res.status(out.http).json(out.body);
  } catch {
    return res.status(502).json({ error: "The search didn't work this time. That doesn't mean there are no studies. Please try again in a minute." });
  }
}

const cards = new Map<string, { at: number; list: StudyCard[] }>();
async function claimStudies(admin: Admin, id: string): Promise<StudyCard[] | null> {
  const hit = cards.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.list;
  const { data: claim } = await admin.from("claims").select("status, sources(pmid, position)").eq("id", id).maybeSingle();
  if (claim?.status !== "published") return null;
  const pmids = [...new Set((claim.sources as { pmid: string | null; position: number }[]).sort((a, b) => a.position - b.position).map((s) => s.pmid).filter((p): p is string => Boolean(p)))].slice(0, 30);
  return shared(`studies:${id}`, async () => {
    const records = pmids.length ? await efetch(pmids) : [];
    const list = records.map(studyCard);
    if (cards.size > 1000) cards.clear();
    cards.set(id, { at: Date.now(), list });
    return list;
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!startPost(req, res)) return;
  if (typeof req.body?.claim === "string") return searchSources(req, res);
  const admin = adminClient();
  if (typeof req.body?.evidence === "string") {
    const id = req.body.evidence;
    if (!/^[a-z0-9-]{1,80}$/.test(id)) return res.status(400).json({ error: "Which claim?" });
    const out = admin ? await claimEvidence(admin, id).catch(() => null) : null;
    return out ? res.status(200).json(out) : res.status(404).json({ error: "No research record for this claim yet." });
  }
  if (typeof req.body?.studies === "string") {
    const id = req.body.studies;
    if (!/^[a-z0-9-]{1,80}$/.test(id)) return res.status(400).json({ error: "Which claim?" });
    if (!admin) return res.status(503).json({ error: "Not set up yet." });
    const ip = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || "unknown";
    if (!cards.has(id) && tooMany(ip)) return res.status(429).json({ error: "Too many requests in a minute. Try again shortly." });
    try {
      const list = await claimStudies(admin, id);
      return list ? res.status(200).json({ credit: NLM_CREDIT, studies: list }) : res.status(404).json({ error: "We couldn't find that claim." });
    } catch {
      return res.status(502).json({ error: "PubMed didn't answer. The links to each study still work." });
    }
  }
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
          ? { pmid, found: true, title: r.title, journal: r.journal, year: r.year, study_type: studyTypeFromPubMed(r.publicationTypes), url: pubmedUrl(pmid), retracted: isRetracted(r) }
          : { pmid, found: false };
      }),
    });
  } catch {
    return res.status(502).json({ error: "Couldn't reach PubMed. Please try again in a minute." });
  }
}
