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
import { cleanDoi, pmcXml, SearchError } from "./pubmed.js";
import { askAgain } from "./retry.js";

export const EUROPE_PMC_CREDIT = "Search results from Europe PMC";
const BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
/** Tests swap in a fake fetch so nothing reaches Europe PMC. */
export function _setEuropePmcFetch(f: FetchLike) { fetcher = f; }

/** One paper from the deep search, with its abstract. */
export type WideHit = {
  /** Europe PMC's own id: a PMID for MED, PMC... for PMC, PPR... for a preprint. */
  id: string; source: string;
  pmid?: string; pmcid?: string; doi?: string;
  title: string; journal: string; year: number | null; firstAuthor?: string;
  pubTypes: string[]; abstract: string;
  /** How many later papers cite it. */
  cited?: number;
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
      ...(Number(r.citedByCount) > 0 ? { cited: Number(r.citedByCount) } : {}),
      preprint: source === "PPR" || pubTypes.includes("preprint"), openAccess: r.isOpenAccess === "Y",
      withdrawn: pubTypes.some((t) => /retracted publication|withdrawn/.test(t)) || /^(withdrawn|retracted)\b/i.test(title),
      url: `https://europepmc.org/article/${source}/${id}`,
    }];
  });
}

/** Up to `max` papers of any kind, a page at a time, best match or most cited first. Throws if Europe PMC fails. */
export async function searchEuropePmcWide(query: string, max = 100, order: "best" | "cited" = "best"): Promise<{ count: number; hits: WideHit[] }> {
  const hits: WideHit[] = [];
  let cursor = "*", count = 0;
  while (hits.length < max) {
    const u = new URL(BASE);
    for (const [k, v] of Object.entries({ query, format: "json", resultType: "core", pageSize: String(Math.min(100, max - hits.length)), cursorMark: cursor, ...(order === "cited" ? { sort: "CITED desc" } : {}) })) u.searchParams.set(k, v);
    const res = await askAgain(() => fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) }));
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

/** How many later papers cite each PubMed paper. Papers nobody cites yet are 0. */
export async function citationCounts(pmids: string[]): Promise<Map<string, number>> {
  const ids = pmids.filter((id) => /^\d{1,9}$/.test(id)), out = new Map<string, number>();
  await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100)).map(async (part) => {
    const u = new URL(BASE);
    for (const [k, v] of Object.entries({ query: `SRC:MED AND (${part.map((id) => `EXT_ID:${id}`).join(" OR ")})`, format: "json", resultType: "lite", pageSize: "100" })) u.searchParams.set(k, v);
    const res = await askAgain(() => fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) }));
    if (!res.ok) throw new SearchError(res.status === 429 ? "rate_limited" : "unavailable", `Europe PMC answered ${res.status}`);
    const body = await res.json() as { resultList?: { result?: { pmid?: string; citedByCount?: number }[] } };
    for (const r of body.resultList?.result ?? []) if (r.pmid) out.set(r.pmid, Number(r.citedByCount) || 0);
  }));
  return out;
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

/** The results from an open-access paper's full text, or null when it isn't open or can't be read.
 *  PubMed Central first, then Europe PMC's copy of the same file. */
export async function fetchFullText(pmcid: string): Promise<string | null> {
  if (!/^PMC\d{1,10}$/.test(pmcid)) return null;
  const copies = [
    () => pmcXml(pmcid),
    async () => {
      const res = await fetcher(`https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`, { signal: AbortSignal.timeout(8_000) });
      return res.ok ? res.text() : "";
    },
  ];
  for (const copy of copies) {
    const text = resultsFromFullText(await copy().catch(() => ""));
    if (text) return text;
  }
  return null;
}

const plain = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
