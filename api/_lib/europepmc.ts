// Europe PMC (run by EMBL-EBI with PubMed Central partners): a free official search of the
// biomedical literature, no key, no cost. https://europepmc.org/RestfulWebService
//
// Why it's here as well as PubMed: it ranks results differently and searches the full text of
// open-access papers too, so it finds studies a PubMed search on the same words can miss.
//
// The deep search (searchEuropePmcWide) also returns papers that aren't in PubMed and preprints.
// Preprints haven't been checked by other scientists: they are labeled, can be shown as background,
// and never count toward a rating. Only PubMed records do, because the checker re-reads those there.
//
// Full text comes only from the open-access set (fullTextXML), which Europe PMC offers for reuse.
//
// Rules we follow: say results come from Europe PMC (EUROPE_PMC_CREDIT), keep requests few (one per
// search), and never suggest Europe PMC endorses MedCheck.
import { cleanDoi, SearchError } from "./pubmed.js";

export const EUROPE_PMC_CREDIT = "Search results from Europe PMC";
const BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
/** Tests swap in a fake fetch so nothing reaches Europe PMC. */
export function _setEuropePmcFetch(f: FetchLike) { fetcher = f; }
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type EuropePmcHit = {
  pmid: string;
  title: string;
  journal: string;
  year: number | null;
  /** Europe PMC's own publication types, such as "review" or "randomized controlled trial". */
  pubTypes: string[];
  /** A Cochrane systematic review: the gold standard for "what does all the evidence say". */
  cochrane: boolean;
  url: string;
};

/** One paper from the deep search, with its abstract. */
export type WideHit = {
  /** Europe PMC's own id: a PMID for MED, PMC... for PMC, PPR... for a preprint. */
  id: string; source: string;
  pmid?: string; pmcid?: string; doi?: string;
  title: string; journal: string; year: number | null; firstAuthor?: string;
  pubTypes: string[]; abstract: string;
  preprint: boolean; openAccess: boolean; withdrawn: boolean;
  url: string;
};

/** Every idea must be there, under any of its names, in the title or abstract. since: only records
 *  Europe PMC first added on or after that day. Pure. */
export function wideQuery(ideas: string[][], since?: string): string {
  const groups = ideas.map((names) => names.map((n) => n.trim()).filter((n) => /^[a-z0-9][a-z0-9 '-]{1,59}$/i.test(n)))
    .filter((names) => names.length)
    .map((names) => `(${names.map((n) => `TITLE_ABS:"${n}"`).join(" OR ")})`);
  if (!groups.length) throw new Error("No usable search words");
  return `${groups.join(" AND ")} AND (SRC:MED OR SRC:PMC OR SRC:PPR)${since ? ` AND FIRST_IDATE:[${since} TO 3000-01-01]` : ""}`;
}

/** Parses a Europe PMC answer with abstracts (resultType=core). Pure. */
export function parseWide(body: unknown): WideHit[] {
  const results = (body as { resultList?: { result?: unknown[] } })?.resultList?.result;
  if (!Array.isArray(results)) return [];
  return (results as Record<string, any>[]).flatMap((r) => {
    const id = String(r.id ?? ""), source = String(r.source ?? "");
    const title = plain(r.title).replace(/\.$/, "");
    if (!/^[A-Z0-9]+$/i.test(id) || !/^(MED|PMC|PPR)$/.test(source) || !title) return [];
    const year = Number(String(r.pubYear ?? "").slice(0, 4));
    const pubTypes = ([r.pubTypeList?.pubType ?? []].flat() as unknown[]).map((t) => String(t).toLowerCase());
    const pmid = /^\d{1,9}$/.test(String(r.pmid ?? "")) ? String(r.pmid) : undefined;
    return [{
      id, source, title, ...(pmid ? { pmid } : {}),
      ...(/^PMC\d+$/.test(String(r.pmcid ?? "")) ? { pmcid: String(r.pmcid) } : {}),
      ...(cleanDoi(r.doi) ? { doi: cleanDoi(r.doi) } : {}),
      journal: plain(r.journalInfo?.journal?.title ?? r.bookOrReportDetails?.publisher ?? ""),
      year: Number.isFinite(year) && year > 0 ? year : null,
      ...(r.authorList?.author?.[0]?.lastName ? { firstAuthor: String(r.authorList.author[0].lastName) } : {}),
      pubTypes, abstract: plain(String(r.abstractText ?? "").replace(/<\/(h\d|p|title)>/gi, ". ")),
      preprint: source === "PPR" || pubTypes.includes("preprint"), openAccess: r.isOpenAccess === "Y",
      withdrawn: pubTypes.some((t) => /retracted publication|withdrawn/.test(t)) || /^(withdrawn|retracted)\b/i.test(title),
      url: `https://europepmc.org/article/${source}/${id}`,
    }];
  });
}

/** Nothing is rated without Europe PMC, so one dropped connection or busy answer gets a second try. */
async function askTwice(u: URL): Promise<Response> {
  const ask = () => fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  try {
    const first = await ask();
    if (first.status !== 429 && first.status < 500) return first;
  } catch (e) {
    // A timeout has already used the time a second try would need.
    if ((e as Error).name === "TimeoutError") throw e;
  }
  await sleep(1000);
  return ask();
}

/** Up to `max` papers of any kind, a page at a time. Throws if Europe PMC fails. */
export async function searchEuropePmcWide(query: string, max = 100): Promise<{ count: number; hits: WideHit[] }> {
  const hits: WideHit[] = [];
  let cursor = "*", count = 0;
  while (hits.length < max) {
    const u = new URL(BASE);
    for (const [k, v] of Object.entries({ query, format: "json", resultType: "core", pageSize: String(Math.min(100, max - hits.length)), cursorMark: cursor })) u.searchParams.set(k, v);
    const res = await askTwice(u);
    if (!res.ok) throw new SearchError(res.status === 429 ? "rate_limited" : res.status === 400 ? "bad_query" : "unavailable", `Europe PMC answered ${res.status}`);
    const body = await res.json() as { hitCount?: number; nextCursorMark?: string; resultList?: { result?: unknown[] }; errMsg?: string };
    if (!body.resultList) throw new SearchError("unavailable", `Europe PMC sent no results list${body.errMsg ? `: ${body.errMsg.slice(0, 80)}` : ""}`);
    count = Number(body.hitCount ?? 0);
    hits.push(...parseWide(body));
    if (!body.nextCursorMark || body.nextCursorMark === cursor || !(body.resultList.result ?? []).length) break;
    cursor = body.nextCursorMark;
  }
  return { count, hits: hits.slice(0, max) };
}

const WANTED = /result|finding|conclusion|discussion|summary/i;
/** The results and conclusions of an article's full text, tables and references left out. Pure. */
export function resultsFromFullText(xml: string, maxChars = 3000): string {
  const body = xml.match(/<body[\s>][\s\S]*?<\/body>/)?.[0] ?? "";
  const heads = [...body.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)];
  const parts: { title: string; text: string }[] = [];
  heads.forEach((h, i) => {
    const title = plain(h[1]);
    if (!WANTED.test(title) || /method/i.test(title)) return;
    const raw = body.slice(h.index! + h[0].length, heads[i + 1]?.index ?? body.length)
      .replace(/<(table-wrap|fig|disp-formula|supplementary-material)\b[\s\S]*?<\/\1>/g, " ").replace(/<\/p>/g, " ");
    const text = plain(raw);
    if (text.length > 40) parts.push({ title, text });
  });
  // Conclusions first when room is short, since they are the shortest and say the most.
  parts.sort((a, b) => Number(/conclusion|summary/i.test(b.title)) - Number(/conclusion|summary/i.test(a.title)));
  let left = maxChars, out = "";
  for (const p of parts) {
    if (left < 200) break;
    const piece = `${p.title.toUpperCase()}: ${p.text.slice(0, Math.min(left, 1500))} `;
    out += piece;
    left -= piece.length;
  }
  return out.trim();
}

/** The results from an open-access paper's full text, or null when it isn't open or can't be read. */
export async function fetchFullText(pmcid: string): Promise<string | null> {
  if (!/^PMC\d{1,10}$/.test(pmcid)) return null;
  try {
    const res = await fetcher(`https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    return resultsFromFullText(await res.text()) || null;
  } catch {
    return null;
  }
}

const SAFE_WORD = /^[a-z0-9][a-z0-9-]{1,39}$/i;

/** The search, written by code from plain words: every word must appear, PubMed records only,
 *  with an abstract, in English. Pure, so tests check it. */
export function europePmcQuery(words: string[]): string {
  const clean = words.map((w) => w.trim().toLowerCase()).filter((w) => SAFE_WORD.test(w));
  if (clean.length === 0) throw new Error("No usable search words");
  return `(${clean.map((w) => `"${w}"`).join(" AND ")}) AND SRC:MED AND HAS_ABSTRACT:y AND LANG:eng`;
}

const plain = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** Parses a Europe PMC search answer (format=json, resultType=lite). Pure. */
export function parseEuropePmc(body: unknown): EuropePmcHit[] {
  const results = (body as { resultList?: { result?: unknown[] } })?.resultList?.result;
  if (!Array.isArray(results)) return [];
  const out: EuropePmcHit[] = [];
  for (const r of results as Record<string, unknown>[]) {
    const pmid = String(r.pmid ?? (r.source === "MED" ? r.id : "") ?? "");
    if (!/^\d{1,9}$/.test(pmid) || out.some((x) => x.pmid === pmid)) continue;
    const title = plain(r.title).replace(/\.$/, "");
    if (!title) continue;
    const journal = plain(r.journalTitle);
    const year = Number(String(r.pubYear ?? "").slice(0, 4));
    const pubTypes = String(r.pubType ?? "").split(/;\s*/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    out.push({
      pmid, title, journal, year: Number.isFinite(year) && year > 0 ? year : null, pubTypes,
      cochrane: /cochrane database/i.test(journal),
      url: `https://europepmc.org/article/MED/${pmid}`,
    });
  }
  return out;
}

/** Up to `max` PubMed-indexed studies that Europe PMC finds for these words. Throws if Europe PMC fails. */
export async function searchEuropePmc(words: string[], max = 8, query = europePmcQuery(words)): Promise<EuropePmcHit[]> {
  const u = new URL(BASE);
  u.searchParams.set("query", query);
  u.searchParams.set("format", "json");
  u.searchParams.set("resultType", "lite");
  u.searchParams.set("pageSize", String(Math.min(Math.max(max, 1), 25)));
  const res = await fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Europe PMC answered ${res.status}`);
  return parseEuropePmc(await res.json()).slice(0, max);
}

