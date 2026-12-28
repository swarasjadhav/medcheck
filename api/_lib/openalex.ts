// OpenAlex: a free index of papers from every field, used only to discover PubMed papers the other
// searches missed. Its own ranking also uses the paper's full text. Off unless OPENALEX_API_KEY is set:
// OpenAlex has required a (free) key since February 2026. https://developers.openalex.org
import { SearchError } from "./pubmed.js";
import { askAgain } from "./retry.js";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
export function _setOpenAlexFetch(f: FetchLike) { fetcher = f; }

/** The PubMed ids in an OpenAlex answer. Pure. */
export function parseOpenAlex(body: unknown): string[] {
  const results = (body as { results?: { ids?: { pmid?: string } }[] })?.results;
  if (!Array.isArray(results)) return [];
  return [...new Set(results.flatMap((r) => String(r?.ids?.pmid ?? "").match(/(\d{1,9})\/?$/)?.[1] ?? []))];
}

export const openAlexKey = () => process.env.OPENALEX_API_KEY?.trim() || null;

/** PubMed ids of the papers OpenAlex ranks highest for these plain words. */
export async function searchOpenAlex(words: string, max = 50): Promise<string[]> {
  const key = openAlexKey();
  if (!key) return [];
  const u = new URL("https://api.openalex.org/works");
  for (const [k, v] of Object.entries({ search: words, per_page: String(Math.min(100, max)), select: "id,ids", api_key: key })) u.searchParams.set(k, v);
  const res = await askAgain(() => fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) }));
  if (!res.ok) throw new SearchError(res.status === 429 ? "rate_limited" : res.status === 401 || res.status === 403 ? "restricted" : "unavailable", `OpenAlex answered ${res.status}`);
  return parseOpenAlex(await res.json());
}
