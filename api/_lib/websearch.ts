// The web search: when PubMed and the other research databases find too little, OUR CODE searches
// the web for pages on trusted health websites (src/lib/trusted-sites.js), such as the CDC, NIH,
// Mayo Clinic or the NHS. The AI never searches: code writes the query from the person's own words,
// keeps only results on the allow-list, and reads each page itself. The AI only summarizes the text
// code copied from those pages.
//
// Search provider: Tavily (https://tavily.com), whose free plan gives 1,000 searches a month with no
// credit card, so it can never charge anything: when the month's searches run out, Tavily refuses
// and the app carries on with the research databases alone. Brave Search also works
// (BRAVE_SEARCH_API_KEY), but it needs a card. Google's own Custom Search JSON API is closed to new
// customers and shuts down on January 1, 2027, so it can't be used.
// Off unless TAVILY_API_KEY (or BRAVE_SEARCH_API_KEY) is set in Vercel. A claim uses one search,
// sometimes two, only when the databases found too little, and the summary is cached for 12 hours.

import { HEALTH_SITES, keyWords, readPage, siteFor, titleFrom, pickQuotes, type FetchLike, type SitePage, type SiteSearchFn } from "./sites.js";

export const webSearchKey = () => process.env.TAVILY_API_KEY?.trim() || process.env.BRAVE_SEARCH_API_KEY?.trim() || null;

export type WebHit = { title: string; url: string; description: string };
/** domains: only search these sites (each covers its subdomains). */
export type WebSearchFn = (query: string, count: number, domains?: string[]) => Promise<WebHit[]>;

/** A page on a trusted site, with the parts of its text that are about the claim. */
export type WebPage = { title: string; url: string; site: string; text: string };

const SEARCH_TIMEOUT_MS = 6000;
const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";
const TAVILY_URL = "https://api.tavily.com/search";
/** After the free searches run out (or the key is refused), stop asking for an hour. */
const PAUSE_MS = 3_600_000;
let pausedUntil = 0;
export const resetWebPause = () => { pausedUntil = 0; };
/** False while the web search is paused (free searches used up or key refused). */
export const webSearchReady = (now = Date.now()) => now >= pausedUntil;
/** Whether the latest web search got an answer. The app only says it searched the web when it did. */
let lastOk = false;
export const lastWebSearchOk = () => lastOk;

/** The web search to use: Tavily when TAVILY_API_KEY is set, else Brave, else none. */
export function makeWebSearch(fetchImpl: FetchLike = fetch): WebSearchFn | null {
  const tavily = process.env.TAVILY_API_KEY?.trim();
  if (tavily) return makeTavilySearch(tavily, fetchImpl);
  return makeBraveSearch(process.env.BRAVE_SEARCH_API_KEY?.trim() || null, fetchImpl);
}

/**
 * One Tavily search (basic depth: 1 of the free plan's 1,000 monthly credits). Returns [] on any
 * error. When Tavily says the free searches are used up, or refuses the key, the web search pauses
 * for an hour so searches stay fast, and the app uses the research databases alone.
 */
export function makeTavilySearch(key: string | null, fetchImpl: FetchLike = fetch, now: () => number = Date.now): WebSearchFn | null {
  if (!key) return null;
  return async (query, count, domains) => {
    lastOk = false;
    if (now() < pausedUntil) return [];
    try {
      const res = await fetchImpl(TAVILY_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({
          query: query.slice(0, 380), search_depth: "basic", max_results: Math.min(count, 20),
          topic: "general", include_answer: false, include_raw_content: false,
          ...(domains?.length ? { include_domains: domains } : {}),
        }),
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
      if ([401, 403, 429, 432, 433].includes(res.status)) {
        pausedUntil = now() + PAUSE_MS;
        console.warn(`Web search: Tavily answered ${res.status} (key refused or free searches used up). Paused for an hour.`);
        return [];
      }
      if (!res.ok) { console.warn(`Web search: Tavily answered ${res.status}.`); return []; }
      const hits = parseTavily(await res.json());
      lastOk = true;
      return hits;
    } catch (e) {
      console.warn(`Web search: Tavily call failed (${(e as Error)?.name ?? "error"}).`);
      return [];
    }
  };
}

/** Tavily's answer as plain hits. Pure. */
export function parseTavily(body: unknown): WebHit[] {
  const results = (body as { results?: unknown[] } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((r) => {
    const x = r as { title?: unknown; url?: unknown; content?: unknown };
    if (typeof x.url !== "string" || typeof x.title !== "string") return [];
    return [{ title: x.title.replace(/\s+/g, " ").trim(), url: x.url, description: typeof x.content === "string" ? x.content : "" }];
  });
}

/** One Brave Search call. Returns [] on any error. */
export function makeBraveSearch(key: string | null, fetchImpl: FetchLike = fetch): WebSearchFn | null {
  if (!key) return null;
  return async (query, count, domains) => {
    lastOk = false;
    try {
      const q = domains?.length ? `${query} (${domains.map((d) => `site:${d}`).join(" OR ")})` : query;
      const url = `${BRAVE_URL}?${new URLSearchParams({ q: q.slice(0, 380), count: String(Math.min(count, 20)), safesearch: "strict", country: "us", search_lang: "en" })}`;
      const res = await fetchImpl(url, {
        headers: { accept: "application/json", "x-subscription-token": key },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
      if (!res.ok) return [];
      const hits = parseBrave(await res.json());
      lastOk = true;
      return hits;
    } catch {
      return [];
    }
  };
}

/** Brave's answer as plain hits. Pure. */
export function parseBrave(body: unknown): WebHit[] {
  const results = (body as { web?: { results?: unknown[] } } | null)?.web?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((r) => {
    const x = r as { title?: unknown; url?: unknown; description?: unknown };
    if (typeof x.url !== "string" || typeof x.title !== "string") return [];
    const strip = (t: string) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    return [{ title: strip(x.title), url: x.url, description: typeof x.description === "string" ? strip(x.description) : "" }];
  });
}

/** The trusted sites the web search is limited to. */
export const SEARCH_SITES = HEALTH_SITES.filter((s) => s.via === "search").map((s) => s.domain);

/** The search words, from the person's own claim: the whole question when restricted to the trusted
 *  sites (web searches understand a plain question best), else its key words plus "health". Pure. */
export function webQuery(words: string[], restricted: boolean, claim = ""): string {
  const question = claim.replace(/[^\p{L}\p{N}' ?-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (restricted && question.split(" ").length >= 2) return question;
  const safe = words.filter((w) => /^[a-z0-9-]+$/.test(w)).join(" ");
  return restricted || safe.endsWith(" health") ? safe : `${safe} health`;
}

/** Links on the allow-list only, each page once (no #part), in the search's order. Pure. */
export function trustedHits(hits: WebHit[]): WebHit[] {
  const seen = new Set<string>();
  return hits.flatMap((h) => {
    if (!siteFor(h.url)) return [];
    const url = h.url.split("#")[0];
    if (seen.has(url)) return [];
    seen.add(url);
    return [{ ...h, url }];
  });
}

/**
 * The part of a page the AI reads: the sentences that share the most words with the claim, kept in
 * the page's order, up to maxChars. Every word is the page's own. "" if nothing on it is about the
 * claim, so the page is skipped. Pure.
 */
export function relevantText(text: string, claim: string, words: string[] = [], maxChars = 1200): string {
  const keys = keyWords(claim, words);
  if (!keys.length) return "";
  const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");
  const keyStems = new Set(keys.map(stem));
  const need = Math.min(2, keyStems.size);
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length >= 40 && x.length <= 500);
  const scored = sentences.map((x, i) => {
    const w = new Set((x.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? []).map(stem));
    let score = 0;
    for (const k of keyStems) if (w.has(k)) score++;
    return { x, i, score };
  }).filter((s) => s.score >= need);
  if (!scored.length) return "";
  const picked: typeof scored = [];
  let size = 0;
  for (const s of [...scored].sort((a, b) => b.score - a.score || a.i - b.i)) {
    if (size + s.x.length + 1 > maxChars) continue;
    picked.push(s);
    size += s.x.length + 1;
  }
  return picked.sort((a, b) => a.i - b.i).map((s) => s.x).join(" ");
}

export type TrustedWebDeps = {
  search: WebSearchFn;
  read?: (url: string) => Promise<string | null>;
};

/**
 * Pages about the claim on trusted health websites. First one search limited to the trusted sites;
 * only if that finds none, one wider search whose results are still filtered to the list. Each page
 * is read by our own server. Never throws: [] when nothing is found.
 */
export async function findTrustedPages(claim: string, words: string[], deps: TrustedWebDeps, max = 4): Promise<WebPage[]> {
  if (words.length < 1) return [];
  const read = deps.read ?? ((u: string) => readPage(u));
  let hits = trustedHits(await deps.search(webQuery(words, true, claim), 20, SEARCH_SITES).catch(() => []));
  if (hits.length === 0) hits = trustedHits(await deps.search(webQuery(words, false), 20).catch(() => []));
  const tried = hits.slice(0, max + 2);
  const texts = await Promise.all(tried.map((h) => read(h.url).catch(() => null)));
  const pages: WebPage[] = [];
  tried.forEach((h, i) => {
    const page = texts[i];
    const text = page ? relevantText(page, claim, words) : "";
    if (!page || !text || pages.length >= max) return;
    pages.push({ title: h.title.length >= 4 ? h.title.slice(0, 200) : titleFrom(page, undefined, h.url), url: h.url, site: siteFor(h.url)!.name, text });
  });
  return pages;
}

/** The same search for the rating drafter's website step (sites.ts makeFindSites). */
export function makeWebSiteSearch(search: WebSearchFn, fetchImpl: FetchLike = fetch): SiteSearchFn {
  return async (claim, topic) => {
    const words = keyWords(claim, topic).slice(0, 6);
    const pages = await findTrustedPages(claim, words, { search, read: (u) => readPage(u, fetchImpl) }, 3);
    const out: SitePage[] = pages.flatMap((p, i) => {
      const quotes = pickQuotes(p.text, claim, topic);
      return quotes.length ? [{ id: `S${i + 1}`, url: p.url, title: p.title, site: p.site, quotes }] : [];
    });
    return { pages: out, cost_usd: 0 };
  };
}
