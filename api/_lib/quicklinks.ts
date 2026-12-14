// The instant first answer for a claim MedCheck doesn't have yet: links to what MedlinePlus and
// PubMed have on it, found in a few seconds, before the slow AI draft. No AI is used and nothing is
// written by an AI, so it costs nothing and gives no rating. The person sees each source's own title,
// labeled "not reviewed by MedCheck yet"; the team's checked rating comes later, after approval.
// Both lookups are free NLM services (see pubmed.ts and medlineplus.ts for their rules).
import { FILTERS, esearch, efetch, pubmedUrl, studyTypeFromPubMed, type PubMedRecord } from "./pubmed.js";
import { searchMedlinePlus, type Topic } from "./medlineplus.js";

export type QuickLink = { title: string; url: string; source: "MedlinePlus" | "PubMed"; detail?: string };

export type QuickDeps = {
  esearch: (term: string, retmax: number) => Promise<{ count: number; pmids: string[] }>;
  efetch: (pmids: string[]) => Promise<PubMedRecord[]>;
  medlineplus: (term: string, retmax: number) => Promise<Topic[]>;
};

const realDeps: QuickDeps = { esearch, efetch, medlineplus: searchMedlinePlus };

/** Stays fast: whatever isn't back by then is left out. */
export const QUICK_TIME_LIMIT_MS = 8000;

const STOP = new Set(("the and you your are can for its not too get use how why who does did has had was were will with " +
  "that this from have make makes made cause causes help helps really true is it be do a an of to in on at or by if " +
  "about after any all also always bad good best better more most much many some every each lot lots thing things people " +
  "say says said hear heard someone everyone actually ever never just very than then there they them what when which " +
  "while would could should into over been being").split(" "));

/** The words that say what the claim is about: 3 letters or more, common words left out. Pure. */
export function quickWords(claim: string): string[] {
  const words = claim.toLowerCase().replace(/[’']/g, "").match(/[a-z][a-z0-9-]{2,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP.has(w)))].slice(0, 5);
}

/** A page counts only when it names most of the claim's words, so a search on "gum" doesn't bring up gum disease. Pure. */
export function aboutClaim(text: string, words: string[]): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const hits = words.filter((w) => t.includes(` ${w}`)).length;
  return hits >= Math.min(words.length, Math.max(2, Math.ceil(words.length * 0.75)));
}

const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

async function pubmedLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  // Every one of the claim's words must be in the study's title or abstract (then its index terms),
  // reviews first, then any study. Dropping a word brings up unrelated studies, so it never does.
  for (const field of ["tiab", "tw"]) {
    const base = words.map((w) => `${w}[${field}]`).join(" AND ");
    for (const filter of [FILTERS.reviews, FILTERS.any]) {
      const { pmids } = await deps.esearch(`${base} AND ${filter} AND ${FILTERS.base}`, 3);
      if (!pmids.length) continue;
      const recs = await deps.efetch(pmids);
      return recs.filter((r) => r.title).map((r) => ({
        title: r.title, url: pubmedUrl(r.pmid), source: "PubMed" as const,
        detail: [studyTypeFromPubMed(r.publicationTypes), r.journal, r.year].filter(Boolean).join(", "),
      }));
    }
  }
  return [];
}

async function medlineLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  const topics = await deps.medlineplus(words.join(" "), 5);
  return topics
    .filter((t) => aboutClaim(`${t.title} ${t.summary.join(" ")}`, words))
    .slice(0, 2)
    .map((t) => ({ title: t.title, url: t.url, source: "MedlinePlus" as const }));
}

/** Up to 2 MedlinePlus pages and 3 PubMed studies about the claim, in a few seconds. Never throws. */
export async function findQuickLinks(claim: string, deps: QuickDeps = realDeps, ms = QUICK_TIME_LIMIT_MS): Promise<QuickLink[]> {
  const words = quickWords(claim);
  if (words.length < 2) return [];
  const [m, p] = await Promise.all([
    withTimeout(medlineLinks(words, deps), ms, [] as QuickLink[]),
    withTimeout(pubmedLinks(words, deps), ms, [] as QuickLink[]),
  ]);
  return [...m, ...p];
}
