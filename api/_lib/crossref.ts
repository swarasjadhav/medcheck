// Crossref (the main DOI registry): checks that a DOI is real, and whether its publisher or Retraction
// Watch has recorded a retraction, correction or warning. Free, no key.
// https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/
//
// Used by the nightly monitor for studies PubMed has nothing on, never while a person waits. We ask one
// at a time and say who is asking (NCBI_EMAIL, when it's set), which is what Crossref asks for.
import { cleanDoi, SearchError, type Notice } from "./pubmed.js";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
export function _setCrossrefFetch(f: FetchLike) { fetcher = f; }

export type CrossrefCheck = { exists: boolean; title?: string; notice?: Notice };

const KINDS: [RegExp, Notice["kind"]][] = [
  [/^(retraction|withdrawal|removal)$/i, "retracted"],
  [/concern|partial.?retraction/i, "concern"],
  [/new.?version|new.?edition/i, "updated"],
  [/erratum|corrigendum|correction|addendum|clarification/i, "corrected"],
];

/** Reads a Crossref work record. The most serious update wins. Pure. */
export function parseCrossref(body: unknown): CrossrefCheck {
  const m = (body as { message?: Record<string, any> })?.message;
  if (!m) return { exists: false };
  const updates = (Array.isArray(m["updated-by"]) ? m["updated-by"] : []) as { type?: string; DOI?: string }[];
  for (const [re, kind] of KINDS) {
    const u = updates.find((x) => re.test(String(x?.type ?? "")));
    if (u) return { exists: true, title: m.title?.[0], notice: { kind, ...(cleanDoi(u.DOI) ? { ref: `doi:${cleanDoi(u.DOI)}` } : {}) } };
  }
  return { exists: true, ...(m.title?.[0] ? { title: String(m.title[0]) } : {}) };
}

/** Looks one DOI up. exists: false when Crossref says there is no such DOI. Throws when it can't tell. */
export async function checkDoi(doi: string): Promise<CrossrefCheck> {
  const clean = cleanDoi(doi);
  if (!clean) return { exists: false };
  const u = new URL(`https://api.crossref.org/works/${encodeURIComponent(clean)}`);
  if (process.env.NCBI_EMAIL) u.searchParams.set("mailto", process.env.NCBI_EMAIL);
  const res = await fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return { exists: false };
  if (!res.ok) throw new SearchError(res.status === 429 ? "rate_limited" : "unavailable", `Crossref answered ${res.status}`);
  return parseCrossref(await res.json());
}
