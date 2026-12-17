// Europe PMC (run by EMBL-EBI with PubMed Central partners): a free official search of the
// biomedical literature, no key, no cost. https://europepmc.org/RestfulWebService
//
// Why it's here as well as PubMed: it ranks results differently and searches the full text of
// open-access papers too, so it finds studies a PubMed search on the same words can miss. We keep
// only records that are also in PubMed (SRC:MED), so every study it adds is a peer-reviewed,
// PubMed-indexed paper that the drafter and the checker can read from PubMed itself. Preprints and
// other unreviewed sources are left out on purpose.
//
// Rules we follow: say results come from Europe PMC (EUROPE_PMC_CREDIT), keep requests few (one per
// search), and never suggest Europe PMC endorses MedCheck.
export const EUROPE_PMC_CREDIT = "Search results from Europe PMC";
const BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
/** Tests swap in a fake fetch so nothing reaches Europe PMC. */
export function _setEuropePmcFetch(f: FetchLike) { fetcher = f; }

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

const SAFE_WORD = /^[a-z0-9][a-z0-9-]{1,39}$/i;

/** The search, written by code from plain words: every word must appear, PubMed records only,
 *  with an abstract, in English. Pure, so tests check it. */
export function europePmcQuery(words: string[]): string {
  const clean = words.map((w) => w.trim().toLowerCase()).filter((w) => SAFE_WORD.test(w));
  if (clean.length === 0) throw new Error("No usable search words");
  return `(${clean.map((w) => `"${w}"`).join(" AND ")}) AND SRC:MED AND HAS_ABSTRACT:y AND LANG:eng`;
}

const SAFE_PHRASE = /^[a-z0-9][a-z0-9 '-]{1,39}$/i;
/** A wider search: any topic phrase AND any outcome phrase (synonyms included). Pure. */
export function europePmcGroupsQuery(topic: string[], outcome: string[]): string {
  const group = (list: string[]) => {
    const ok = list.map((p) => p.trim().toLowerCase().replace(/'/g, "")).filter((p) => SAFE_PHRASE.test(p)).slice(0, 6);
    if (!ok.length) throw new Error("No usable search words");
    return `(${ok.map((p) => `"${p}"`).join(" OR ")})`;
  };
  return `${group(topic)} AND ${group(outcome)} AND SRC:MED AND HAS_ABSTRACT:y AND LANG:eng`;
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

/** The wider search with synonyms: any topic phrase AND any outcome phrase. */
export const searchEuropePmcGroups = (topic: string[], outcome: string[], max = 8) =>
  searchEuropePmc([], max, europePmcGroupsQuery(topic, outcome));
