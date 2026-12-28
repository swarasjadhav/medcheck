// MedlinePlus (U.S. National Library of Medicine, part of NIH): a free official source, no key,
// no cost. https://medlineplus.gov/about/developers/webservices
//
// Rules we follow: at most 85 requests a minute per IP (we make one or two per claim), say the
// information comes from MedlinePlus.gov (MEDLINEPLUS_CREDIT), never use their logo or suggest
// they endorse MedCheck. Their own guidance says to cache results for 12 to 24 hours; we only
// look a topic up when a claim is drafted or checked.
import { XMLParser } from "fast-xml-parser";
import { askAgain } from "./retry.js";
import type { SitePage } from "./sites.js";

export const MEDLINEPLUS_CREDIT = "Health topic summaries from MedlinePlus.gov";
const BASE = "https://wsearch.nlm.nih.gov/ws/query";
const TOOL = "medcheck";
const MAX_PARAGRAPHS = 6;

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
/** Tests swap in a fake fetch so nothing reaches NLM. */
export function _setMedlinePlusFetch(f: FetchLike) { fetcher = f; }

export type Topic = { url: string; title: string; summary: string[] };

const decode = (s: string) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&nbsp;/g, " ")
  .replace(/&amp;/g, "&");

/** HTML to plain paragraphs. The summary arrives as escaped HTML inside the XML. */
export function paragraphs(html: string): string[] {
  const text = decode(decode(html))   // escaped once in the XML, sometimes twice
    .replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ");
  return text.split(/\n+/).map((p) => p.trim()).filter((p) => p.length >= 20);
}

const plain = (s: string) => paragraphs(`<p>${s}</p>`).join(" ").trim() || decode(s).replace(/<[^>]+>/g, "").trim();

/** Parses a MedlinePlus search result. Pure, so tests drive it. */
export function parseMedlinePlus(xml: string): Topic[] {
  const doc = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: "@_", stopNodes: ["*.content"], processEntities: false,
    isArray: (name) => name === "document" || name === "content",
  }).parse(xml);
  const docs: unknown[] = doc?.nlmSearchResult?.list?.document ?? [];
  const out: Topic[] = [];
  for (const d of docs as Record<string, unknown>[]) {
    const url = String(d["@_url"] ?? "");
    const contents = (d.content ?? []) as Record<string, unknown>[];
    const get = (name: string) => {
      const c = contents.find((x) => String(x["@_name"]).toLowerCase() === name.toLowerCase());
      return c ? String(c["#text"] ?? "") : "";
    };
    const title = plain(get("title"));
    const summary = paragraphs(get("FullSummary")).slice(0, MAX_PARAGRAPHS);
    if (url.startsWith("https://medlineplus.gov/") && title && summary.length) out.push({ url, title, summary });
  }
  return out;
}

export async function searchMedlinePlus(term: string, retmax: number): Promise<Topic[]> {
  const u = new URL(BASE);
  u.searchParams.set("db", "healthTopics");
  u.searchParams.set("term", term);
  u.searchParams.set("retmax", String(retmax));
  u.searchParams.set("tool", TOOL);
  if (process.env.NCBI_EMAIL) u.searchParams.set("email", process.env.NCBI_EMAIL);
  const res = await askAgain(() => fetcher(u, { headers: { accept: "application/xml" }, signal: AbortSignal.timeout(10_000) }));
  if (!res.ok) throw new Error(`MedlinePlus answered ${res.status}`);
  return parseMedlinePlus(await res.text());
}

/** The drafter's free website source. Up to two health topic pages for the claim's main topic. */
export async function findMedlinePlus(topic: string[]): Promise<SitePage[]> {
  const words = topic.map((t) => t.replace(/[^\p{L}\p{N} -]/gu, " ").trim()).filter(Boolean).slice(0, 3);
  if (!words.length) return [];
  const term = words.map((w) => (w.includes(" ") ? `"${w}"` : w)).join(" OR ");
  const topics = await searchMedlinePlus(term, 2);
  return topics.map((t) => ({ id: "", url: t.url, title: t.title, site: "MedlinePlus", quotes: t.summary }));
}

/** The checker's fresh read of a MedlinePlus page: the summary as MedlinePlus serves it today. */
export async function refetchMedlinePlus(url: string, title: string): Promise<string | null> {
  const topics = await searchMedlinePlus(`title:"${title.replace(/"/g, "")}"`, 5);
  const t = topics.find((x) => x.url.replace(/\/$/, "") === url.replace(/\/$/, ""));
  return t ? t.summary.join("\n") : null;
}
