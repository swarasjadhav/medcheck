// PubMed search through NCBI E-utilities (ESearch to find PMIDs, EFetch to read records).
//
// Rules we follow (National Library of Medicine):
//   - Credit NLM near results: NLM_CREDIT below. Never suggest NLM endorses MedCheck.
//   - Abstracts can be copyrighted. They are read by the AI and the team only.
//     The public app shows our own summary, plus title, journal, year and a PubMed link.
//   - Speed limit: 3 requests a second without an API key, 10 with one
//     (https://www.ncbi.nlm.nih.gov/books/NBK25497/). We stay under it and retry on 429.
//
// Vercel environment variables: NCBI_API_KEY, NCBI_EMAIL (server only, never VITE_).
import { XMLParser } from "fast-xml-parser";

export const NLM_CREDIT = "Courtesy of the U.S. National Library of Medicine";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const TOOL = "medcheck";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Tests swap in a fake fetch so nothing reaches NCBI. */
export function _setTestHooks(hooks: { fetch?: FetchLike; sleep?: (ms: number) => Promise<void> }) {
  if (hooks.fetch) fetcher = hooks.fetch;
  if (hooks.sleep) sleep = hooks.sleep;
}

// Every copy of a server function counts toward NCBI's limit, so leave room.
let nextSlot = 0;
async function waitForSlot(): Promise<void> {
  const gap = process.env.NCBI_API_KEY ? 150 : 400;
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + gap;
  if (wait > 0) await sleep(wait);
}

async function eutils(path: string, params: Record<string, string>): Promise<Response> {
  const url = new URL(`${EUTILS}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("tool", TOOL);
  if (process.env.NCBI_EMAIL) url.searchParams.set("email", process.env.NCBI_EMAIL);
  if (process.env.NCBI_API_KEY) url.searchParams.set("api_key", process.env.NCBI_API_KEY);

  for (let attempt = 0; attempt < 4; attempt++) {
    await waitForSlot();
    const res = await fetcher(url, { signal: AbortSignal.timeout(15_000) });
    if (res.ok) return res;
    // 429 = too many requests; 5xx = NCBI is busy. Wait longer each time.
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    throw new Error(`PubMed ${path} failed with HTTP ${res.status}`);
  }
  throw new Error(`PubMed ${path} kept failing after 4 tries`);
}

// Filters are written in code, so the AI never writes search syntax itself.
export const FILTERS = {
  reviews: '(systematic[sb] OR "Meta-Analysis"[pt] OR "Practice Guideline"[pt] OR "Guideline"[pt])',
  trials: '"Randomized Controlled Trial"[pt]',
  // Older controlled trials (often double-blind crossover trials) are sometimes filed as controlled or
  // clinical trials rather than randomized ones.
  controlled: '("Randomized Controlled Trial"[pt] OR "Controlled Clinical Trial"[pt] OR "Clinical Trial"[pt])',
  observational: '("Cohort Studies"[mh] OR "Case-Control Studies"[mh])',
  // No study-type filter: used only when the typed searches find few studies.
  any: "hasabstract",
  // Records with an abstract, in English, about people (keeps new, not-yet-indexed records).
  base: "hasabstract AND english[la] NOT (animals[mh] NOT humans[mh])",
} as const;

// Only plain words, spaces, hyphens and apostrophes are allowed in a search phrase.
const SAFE_PHRASE = /^[a-z0-9][a-z0-9 '\-]{1,39}$/i;

export function cleanPhrases(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const raw of list) {
    const p = String(raw ?? "").trim().replace(/\s+/g, " ");
    if (SAFE_PHRASE.test(p) && !out.includes(p.toLowerCase())) out.push(p.toLowerCase());
    if (out.length === 5) break;
  }
  return out;
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "from", "your", "you", "are", "can", "does", "that", "this", "into", "than", "more", "less"]);

/** tiab: title and abstract. tw: also PubMed's subject headings (MeSH), where older studies are often
 *  filed under a term like "Attention Deficit Disorder with Hyperactivity" without using the
 *  claim's own words in the abstract. */
export type SearchField = "tiab" | "tw";

export function buildTerm(topic: string[], outcome: string[], filter: string, field: SearchField = "tiab"): string {
  const a = cleanPhrases(topic);
  const b = cleanPhrases(outcome);
  if (a.length === 0 || b.length === 0) throw new Error("No usable search words");
  // A phrase's words must all be in the title or abstract, in any order. As one exact phrase,
  // "sugar intake" would miss a paper that says "intake of sugar".
  const words = (p: string) => p.split(" ").filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  const one = (p: string) => {
    const w = words(p);
    return w.length > 1 ? "(" + w.map((x) => `"${x}"[${field}]`).join(" AND ") + ")" : `"${w[0] ?? p}"[${field}]`;
  };
  const group = (list: string[]) => "(" + list.map(one).join(" OR ") + ")";
  return `${group(a)} AND ${group(b)} AND ${filter} AND ${FILTERS.base}`;
}

export async function esearch(term: string, retmax = 8): Promise<{ count: number; pmids: string[] }> {
  // NCBI sometimes answers 200 with an error inside ("API rate limit exceeded", or
  // esearchresult.ERROR "Search Backend failed") and an empty list. That isn't "no studies":
  // wait and ask again, and if it keeps happening, say PubMed failed.
  let problem = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(2000 * 2 ** (attempt - 1));
    const res = await eutils("esearch.fcgi", {
      db: "pubmed", term, retmax: String(retmax), retmode: "json", sort: "relevance",
    });
    const body = (await res.json().catch(() => ({ error: "unreadable answer" }))) as {
      error?: string; esearchresult?: { count?: string; idlist?: string[]; ERROR?: string };
    };
    problem = body.error || body.esearchresult?.ERROR || (body.esearchresult ? "" : "no search result in the answer");
    if (problem) continue;
    const pmids = (body.esearchresult?.idlist ?? []).filter((id) => /^\d{1,9}$/.test(id));
    return { count: Number(body.esearchresult?.count ?? 0), pmids };
  }
  throw new Error(`PubMed search had an error: ${String(problem).slice(0, 80)}`);
}

export type PubMedRecord = {
  pmid: string;
  title: string;
  journal: string;
  year: number | null;
  publicationTypes: string[];
  /** For the AI and the team only. Never shown in the public app or stored for the public. */
  abstract: string;
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  stopNodes: ["*.ArticleTitle", "*.AbstractText"],
  isArray: (name) => ["PubmedArticle", "AbstractText", "PublicationType"].includes(name),
});

// Text can hold tags like <i>. Keep the words, drop the tags.
const plain = (v: unknown): string => {
  const raw = typeof v === "object" && v !== null ? String((v as Record<string, unknown>)["#text"] ?? "") : String(v ?? "");
  return raw.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
};

export function parsePubMedXml(xml: string): PubMedRecord[] {
  const doc = parser.parse(xml);
  const articles: any[] = doc?.PubmedArticleSet?.PubmedArticle ?? [];
  const out: PubMedRecord[] = [];
  for (const a of articles) {
    const cit = a?.MedlineCitation;
    const art = cit?.Article;
    if (!cit || !art) continue;
    const pmid = plain(cit.PMID);
    if (!/^\d{1,9}$/.test(pmid)) continue;
    const parts: any[] = art.Abstract?.AbstractText ?? [];
    const abstract = parts
      .map((p) => {
        const label = typeof p === "object" && p !== null ? p["@_Label"] : undefined;
        return (label ? `${label}: ` : "") + plain(p);
      })
      .join(" ");
    const date = art.Journal?.JournalIssue?.PubDate ?? {};
    const yearText = date.Year ?? date.MedlineDate;
    const year = yearText ? Number(String(yearText).slice(0, 4)) : NaN;
    out.push({
      pmid,
      title: plain(art.ArticleTitle),
      journal: plain(art.Journal?.Title),
      year: Number.isFinite(year) ? year : null,
      publicationTypes: (art.PublicationTypeList?.PublicationType ?? []).map(plain),
      abstract,
    });
  }
  return out;
}

export async function efetch(pmids: string[]): Promise<PubMedRecord[]> {
  const ids = pmids.filter((id) => /^\d{1,9}$/.test(id));
  if (ids.length === 0) return [];
  const res = await eutils("efetch.fcgi", { db: "pubmed", id: ids.join(","), rettype: "abstract", retmode: "xml" });
  return parsePubMedXml(await res.text());
}

/** Best evidence first: reviews and guidelines, then trials, then observational studies. */
export async function findEvidence(topic: string[], outcome: string[], max = 15, opts: { subjectHeadings?: boolean } = {}): Promise<PubMedRecord[]> {
  const field: SearchField = opts.subjectHeadings ? "tw" : "tiab";
  const reviews = await esearch(buildTerm(topic, outcome, FILTERS.reviews, field), 8);
  const trials = await esearch(buildTerm(topic, outcome, opts.subjectHeadings ? FILTERS.controlled : FILTERS.trials, field), 8);
  if (opts.subjectHeadings) {
    // A search for trials only: the observational studies were already found.
    return efetch([...new Set([...reviews.pmids, ...trials.pmids])].slice(0, max));
  }
  let ids = [...new Set([...reviews.pmids, ...trials.pmids])];
  if (ids.length < 6) {
    const obs = await esearch(buildTerm(topic, outcome, FILTERS.observational, field), 6);
    ids = [...new Set([...ids, ...obs.pmids])];
  }
  // Some claims have few studies, and those aren't always tagged with a study type yet.
  // Then also take the best matches of any kind, so a thin topic isn't left with one study.
  if (ids.length < 6) {
    const any = await esearch(buildTerm(topic, outcome, FILTERS.any, field), 6);
    ids = [...new Set([...ids, ...any.pmids])];
  }
  return efetch(ids.slice(0, max));
}

export const pubmedUrl = (pmid: string) => `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;

/** A short label for the kind of study, from PubMed's own publication types. */
export function studyTypeFromPubMed(types: string[]): string | null {
  const t = types.map((x) => x.toLowerCase());
  if (t.includes("meta-analysis")) return "Meta-analysis";
  if (t.includes("systematic review")) return "Systematic review";
  if (t.some((x) => x.includes("guideline"))) return "Guideline";
  if (t.includes("randomized controlled trial")) return "Randomized trial";
  if (t.includes("review")) return "Review";
  return null;
}

/** The study design PubMed itself records, when it records one of the designs the rubric weighs.
 *  Code uses it in place of the AI's guess, so both readers rate the same design. */
export function designFromPubMed(types: string[]): "systematic_review_meta_analysis" | "guideline" | "rct" | null {
  const t = types.map((x) => x.toLowerCase());
  if (t.includes("meta-analysis") || t.includes("systematic review")) return "systematic_review_meta_analysis";
  if (t.includes("practice guideline") || t.includes("guideline")) return "guideline";
  if (t.includes("randomized controlled trial")) return "rct";
  return null;
}
