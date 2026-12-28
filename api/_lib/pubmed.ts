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

/** Why a database search didn't give an answer. Never the same thing as "no studies". */
export type SearchFailure = "rate_limited" | "timeout" | "unavailable" | "bad_query" | "restricted";
export class SearchError extends Error {
  constructor(public kind: SearchFailure, message: string) { super(message); this.name = "SearchError"; }
}
/** What kind of failure an error is, for the database's status. */
export function failureOf(e: unknown): SearchFailure {
  if (e instanceof SearchError) return e.kind;
  const text = `${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? ""}`;
  if (/timeout|abort|too long/i.test(text)) return "timeout";
  if (/\b429\b|rate limit/i.test(text)) return "rate_limited";
  if (/\b40[13]\b/.test(text)) return "restricted";
  if (/\b400\b/.test(text)) return "bad_query";
  return "unavailable";
}

async function eutils(path: string, params: Record<string, string>, ids: string[] = []): Promise<Response> {
  const url = new URL(`${EUTILS}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (const id of ids) url.searchParams.append("id", id);
  url.searchParams.set("tool", TOOL);
  if (process.env.NCBI_EMAIL) url.searchParams.set("email", process.env.NCBI_EMAIL);
  if (process.env.NCBI_API_KEY) url.searchParams.set("api_key", process.env.NCBI_API_KEY);

  let last = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitForSlot();
    const res = await fetcher(url, { signal: AbortSignal.timeout(15_000) });
    if (res.ok) return res;
    // 429 = too many requests; 5xx = NCBI is busy. Wait longer each time.
    if (res.status === 429 || res.status >= 500) {
      last = res.status;
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    throw new SearchError(res.status === 400 ? "bad_query" : res.status === 401 || res.status === 403 ? "restricted" : "unavailable",
      `PubMed ${path} failed with HTTP ${res.status}`);
  }
  throw new SearchError(last === 429 ? "rate_limited" : "unavailable", `PubMed ${path} kept failing after 4 tries`);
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
  // The deep search (research.ts): any language and records with no abstract too, so they can be
  // listed. Code never lets the AI read a study that has no abstract.
  wide: "NOT (animals[mh] NOT humans[mh])",
  // Studies that looked and found nothing, so the search doesn't only bring back agreement.
  noEffect: '("no effect"[tiab] OR "no association"[tiab] OR "not associated"[tiab] OR "no significant difference"[tiab] OR ' +
    '"no significant effect"[tiab] OR "no evidence"[tiab] OR "did not improve"[tiab] OR "did not increase"[tiab] OR "did not reduce"[tiab] OR "inconsistent"[tiab])',
  cochrane: '"Cochrane Database Syst Rev"[ta]',
} as const;

/** Only records PubMed added on or after a day (its own indexing date, not the paper's date), so an
 *  older paper that PubMed adds today is still found. day: YYYY-MM-DD. */
export const addedSince = (day: string) => `("${day.replaceAll("-", "/")}"[crdt] : "3000"[crdt])`;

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

export async function esearch(term: string, retmax = 8, retstart = 0): Promise<{ count: number; pmids: string[] }> {
  // NCBI sometimes answers 200 with an error inside ("API rate limit exceeded", or
  // esearchresult.ERROR "Search Backend failed") and an empty list. That isn't "no studies":
  // wait and ask again, and if it keeps happening, say PubMed failed.
  let problem = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(2000 * 2 ** (attempt - 1));
    const res = await eutils("esearch.fcgi", {
      db: "pubmed", term, retmax: String(retmax), retmode: "json", sort: "relevance",
      ...(retstart ? { retstart: String(retstart) } : {}),
    });
    const body = (await res.json().catch(() => ({ error: "unreadable answer" }))) as {
      error?: string; esearchresult?: { count?: string; idlist?: string[]; ERROR?: string };
    };
    problem = body.error || body.esearchresult?.ERROR || (body.esearchresult ? "" : "no search result in the answer");
    if (problem) continue;
    const pmids = (body.esearchresult?.idlist ?? []).filter((id) => /^\d{1,9}$/.test(id));
    return { count: Number(body.esearchresult?.count ?? 0), pmids };
  }
  throw new SearchError(/rate limit/i.test(String(problem)) ? "rate_limited" : "unavailable", `PubMed search had an error: ${String(problem).slice(0, 80)}`);
}

/** The medical subject headings (MeSH) PubMed itself puts in place of everyday words: "tiredness" is
 *  "fatigue". One free request for all the words. from: the words PubMed matched. */
export type Heading = { from: string; headings: string[] };
export async function subjectHeadings(names: string[]): Promise<Heading[]> {
  const safe = names.map((n) => n.replace(/[^\p{L}\p{N} -]/gu, " ").trim()).filter(Boolean);
  if (!safe.length) return [];
  const res = await eutils("esearch.fcgi", { db: "pubmed", term: safe.map((n) => `(${n})`).join(" AND "), retmax: "0", retmode: "json" });
  return parseHeadings(await res.json());
}
/** Pure. */
export function parseHeadings(body: unknown): Heading[] {
  const r = (body as { error?: string; esearchresult?: { translationset?: { from?: string; to?: string }[]; ERROR?: string } });
  if (r?.error || r?.esearchresult?.ERROR || !r?.esearchresult) throw new SearchError("unavailable", "PubMed sent no headings");
  return (r.esearchresult.translationset ?? []).flatMap((t) => {
    const headings = [...String(t.to ?? "").matchAll(/"([^"]+)"\[MeSH Terms\]/g)].map((m) => m[1].toLowerCase()).filter((h) => /^[a-z0-9][a-z0-9 -]+$/.test(h));
    return headings.length ? [{ from: String(t.from ?? "").toLowerCase().replaceAll('"', ""), headings: [...new Set(headings)] }] : [];
  });
}

/** Papers PubMed lists as similar to each of these, closest first, one list per paper. It compares the
 *  words and headings of the whole record, so it finds papers that call the same thing something else. */
export async function similarPapers(pmids: string[], each = 20): Promise<string[]> {
  const ids = pmids.filter((id) => /^\d{1,9}$/.test(id));
  if (!ids.length) return [];
  const res = await eutils("elink.fcgi", { dbfrom: "pubmed", db: "pubmed", cmd: "neighbor_score", linkname: "pubmed_pubmed", retmode: "json" }, ids);
  return parseSimilar(await res.json(), each);
}
/** The lists, interleaved, without the papers asked about. Pure. */
export function parseSimilar(body: unknown, each: number): string[] {
  const sets = (body as { linksets?: { ids?: unknown[]; linksetdbs?: { linkname?: string; links?: ({ id?: unknown } | string)[] }[] }[] })?.linksets;
  if (!Array.isArray(sets)) throw new SearchError("unavailable", "PubMed sent no similar papers");
  const asked = new Set(sets.flatMap((s) => (s.ids ?? []).map(String)));
  const lists = sets.map((s) => (s.linksetdbs?.find((d) => d.linkname === "pubmed_pubmed")?.links ?? [])
    .map((l) => String(typeof l === "object" ? l.id : l)).filter((id) => /^\d{1,9}$/.test(id) && !asked.has(id)).slice(0, each));
  return [...new Set(Array.from({ length: each }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat())];
}

/** Results are asked for a page at a time, until `max` or the end. */
export const PAGE_SIZE = 100;
export async function esearchPaged(term: string, max: number, search: (term: string, retmax: number, retstart?: number) => Promise<{ count: number; pmids: string[] }> = esearch): Promise<{ count: number; pmids: string[] }> {
  const pmids: string[] = [];
  let count = 0;
  for (let start = 0; start < max; start += PAGE_SIZE) {
    const page = await search(term, Math.min(PAGE_SIZE, max - start), start);
    count = page.count;
    for (const id of page.pmids) if (!pmids.includes(id)) pmids.push(id);
    if (page.pmids.length === 0 || start + PAGE_SIZE >= count) break;
  }
  return { count, pmids };
}

export type PubMedRecord = {
  pmid: string;
  title: string;
  journal: string;
  year: number | null;
  publicationTypes: string[];
  /** For the AI and the team only. Never shown in the public app or stored for the public. */
  abstract: string;
  /** The abstract's own labeled parts, when it has them ("RESULTS", "CONCLUSIONS"). */
  sections?: { label: string; text: string }[];
  doi?: string;
  pmcid?: string;
  firstAuthor?: string;
  /** "Burgard B", or a group's name. */
  authors?: string[];
  /** "2018 Feb", as PubMed gives it. */
  published?: string;
  /** The authors' own summary for readers who aren't scientists, when PubMed has one. */
  plainSummary?: string;
  language?: string;
  /** What PubMed says happened to the paper after it was published. */
  notice?: Notice;
  /** PMIDs in the paper's reference list, when PubMed has it. Shows which studies a review covers. */
  references?: string[];
  /** PubMed's subject headings for the paper. */
  headings?: string[];
  /** Trial register numbers (NCT...). Two papers with the same one report the same trial. */
  registered?: string[];
  /** The results and conclusions from the open-access full text, added when the abstract is thin. */
  fullText?: string;
};

/** retracted: withdrawn by the journal. concern: the journal warned readers. corrected: an erratum,
 *  which often changes little. updated: a newer version exists. */
export type Notice = { kind: "retracted" | "concern" | "corrected" | "updated"; pmid?: string; ref?: string };
const NOTICE_TYPES: [string, Notice["kind"]][] = [
  ["RetractionIn", "retracted"], ["PartialRetractionIn", "concern"], ["ExpressionOfConcernIn", "concern"],
  ["CorrectedandRepublishedIn", "updated"], ["UpdateIn", "updated"], ["ErratumIn", "corrected"],
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  stopNodes: ["*.ArticleTitle", "*.AbstractText"],
  isArray: (name) => ["PubmedArticle", "AbstractText", "PublicationType", "CommentsCorrections", "ArticleId", "Reference", "Author", "Language", "ELocationID"].includes(name),
});

// Text can hold tags like <i>. Keep the words, drop the tags.
const plain = (v: unknown): string => {
  const raw = typeof v === "object" && v !== null ? String((v as Record<string, unknown>)["#text"] ?? "") : String(v ?? "");
  return raw.replace(/<[^>]+>/g, "")
    .replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (_, hex, dec) => { const n = hex ? parseInt(hex, 16) : Number(dec); return n > 31 && n <= 0x10ffff ? String.fromCodePoint(n) : " "; })
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
};

/** A DOI in one form (lower case, no https://doi.org/), or undefined if it isn't one. Pure. */
export function cleanDoi(raw: unknown): string | undefined {
  const d = String(raw ?? "").trim().toLowerCase().replace(/^(https?:\/\/)?(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
  return /^10\.\d{4,9}\/\S+$/.test(d) ? d : undefined;
}

/** The most serious thing PubMed records about a paper. Pure. */
function noticeOf(types: string[], links: any[]): Notice | undefined {
  for (const [type, kind] of NOTICE_TYPES) {
    const hit = links.find((l) => l?.["@_RefType"] === type);
    if (hit) return { kind, ...(plain(hit.PMID) ? { pmid: plain(hit.PMID) } : {}), ...(plain(hit.RefSource) ? { ref: plain(hit.RefSource).slice(0, 200) } : {}) };
    if (kind === "retracted" && types.includes("Retracted Publication")) return { kind };
  }
  return undefined;
}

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
    const sections = parts.flatMap((p) => {
      const label = typeof p === "object" && p !== null ? String(p["@_NlmCategory"] || p["@_Label"] || "") : "";
      return label ? [{ label: label.toUpperCase(), text: plain(p) }] : [];
    });
    const types: string[] = (art.PublicationTypeList?.PublicationType ?? []).map(plain);
    const idOf = (kind: string): string => plain((a.PubmedData?.ArticleIdList?.ArticleId ?? []).find((x: any) => x?.["@_IdType"] === kind));
    const doi = cleanDoi(idOf("doi") || plain((art.ELocationID ?? []).find((x: any) => x?.["@_EIdType"] === "doi")));
    const pmcid = /^PMC\d+$/.test(idOf("pmc")) ? idOf("pmc") : undefined;
    const lists = [a.PubmedData?.ReferenceList ?? []].flat() as any[];
    const references = [...new Set(lists.flatMap((l) => (l?.Reference ?? []) as any[])
      .flatMap((r) => (r?.ArticleIdList?.ArticleId ?? []) as any[])
      .filter((x) => x?.["@_IdType"] === "pubmed").map((x) => plain(x)).filter((x) => /^\d{1,9}$/.test(x)))];
    const headings = ([cit.MeshHeadingList?.MeshHeading ?? []].flat() as any[]).map((h) => plain(h?.DescriptorName).toLowerCase()).filter(Boolean);
    const banks = ([art.DataBankList?.DataBank ?? []].flat() as any[]).flatMap((b) => [b?.AccessionNumberList?.AccessionNumber ?? []].flat()).map(plain);
    const registered = [...new Set([...banks, abstract].flatMap((t) => t.match(/\b(NCT\d{8}|ISRCTN\d{8}|ACTRN\d{14})\b/g) ?? []))];
    const people: any[] = art.AuthorList?.Author ?? [];
    const author = people[0];
    const authors = people.map((p) => (plain(p?.LastName) ? `${plain(p.LastName)} ${plain(p.Initials)}`.trim() : plain(p?.CollectiveName))).filter(Boolean);
    const other = ([cit.OtherAbstract ?? []].flat() as any[]).find((o) => /plain-language-summary/i.test(String(o?.["@_Type"] ?? "")) && /^(eng?)?$/i.test(String(o?.["@_Language"] ?? "")));
    const plainSummary = other ? ([other.AbstractText ?? []].flat() as any[]).map(plain).join(" ").trim() : "";
    const notice = noticeOf(types, cit.CommentsCorrectionsList?.CommentsCorrections ?? []);
    const language = plain((art.Language ?? [])[0]);
    const date = art.Journal?.JournalIssue?.PubDate ?? {};
    const published = plain(date.MedlineDate) || [date.Year, date.Month, date.Day].map(plain).filter(Boolean).join(" ");
    const yearText = date.Year ?? date.MedlineDate;
    const year = yearText ? Number(String(yearText).slice(0, 4)) : NaN;
    out.push({
      pmid,
      title: plain(art.ArticleTitle),
      journal: plain(art.Journal?.Title),
      year: Number.isFinite(year) ? year : null,
      publicationTypes: types,
      abstract,
      ...(sections.length > 1 ? { sections } : {}),
      ...(doi ? { doi } : {}), ...(pmcid ? { pmcid } : {}),
      ...(plain(author?.LastName) ? { firstAuthor: plain(author.LastName) } : {}),
      ...(authors.length ? { authors } : {}), ...(published ? { published } : {}), ...(plainSummary ? { plainSummary } : {}),
      ...(language ? { language } : {}),
      ...(notice ? { notice } : {}),
      ...(references.length ? { references } : {}),
      ...(headings.length ? { headings } : {}), ...(registered.length ? { registered } : {}),
    });
  }
  return out;
}

export async function efetch(pmids: string[]): Promise<PubMedRecord[]> {
  const ids = pmids.filter((id) => /^\d{1,9}$/.test(id));
  const out: PubMedRecord[] = [];
  // NCBI takes about 200 ids in one request.
  for (let i = 0; i < ids.length; i += 200) {
    const res = await eutils("efetch.fcgi", { db: "pubmed", id: ids.slice(i, i + 200).join(","), rettype: "abstract", retmode: "xml" });
    out.push(...parsePubMedXml(await res.text()));
  }
  return out;
}

/** An article's full text from PubMed Central, as XML. Publishers who don't allow it send no body. */
export async function pmcXml(pmcid: string): Promise<string> {
  return (await eutils("efetch.fcgi", { db: "pmc", id: pmcid.replace(/^PMC/, ""), retmode: "xml" })).text();
}

/** True for a paper that may not count as evidence any more. */
export const isRetracted = (r: Pick<PubMedRecord, "notice" | "publicationTypes">) =>
  r.notice?.kind === "retracted" || r.publicationTypes.includes("Retracted Publication");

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
  if (t.some((x) => x.includes("clinical trial"))) return "Clinical trial";
  if (t.includes("observational study")) return "Observational study";
  if (t.includes("case reports")) return "Case report";
  if (t.includes("editorial") || t.includes("comment") || t.includes("letter")) return "Editorial or letter";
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
