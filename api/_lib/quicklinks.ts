// What the app shows of a search: the article list, and the sources the AI summarizes. Both come from
// one evidence record (research.ts), so the list, the summary and the rating use the same studies.
//
// No AI searches and nothing here is written by an AI. The person sees each source's own title and a
// link to it. No rating is given here.
import { pubmedUrl, type PubMedRecord } from "./pubmed.js";
import { abstractFor } from "./abstracts.js";
import { realDeps, research, type Evidence, type ResearchDeps } from "./research.js";
import { quickWords } from "./words.js";

export { aboutClaim, quickWords } from "./words.js";

export type QuickLink = {
  title: string; url: string;
  source: "MedlinePlus" | "PubMed" | "Europe PMC" | "ClinicalTrials.gov" | "Health website";
  detail?: string;
};

/** Most links from each source in the list. The rest are under "View all sources". */
export const MAX_LINKS = { medlineplus: 2, pubmed: 10, preprints: 2, trials: 3 } as const;
/** Stays fast: a database that isn't back by then is reported as not answered. */
export const QUICK_TIME_LIMIT_MS = 14_000;

const trialDetail = (t: Evidence["trials"][number]) =>
  ["Registered trial", t.status, t.hasResults ? "results posted" : "no results posted"].filter(Boolean).join(", ");

/** The list for a search: health topic pages, the best studies, then registered trials. Pure. */
export function linksFrom(e: Evidence): QuickLink[] {
  const read = e.papers.filter((p) => p.read);
  return [
    ...e.pages.filter((p) => p.site === "MedlinePlus").slice(0, MAX_LINKS.medlineplus).map((p) => ({ title: p.title, url: p.url, source: "MedlinePlus" as const })),
    ...read.filter((p) => p.pmid).slice(0, MAX_LINKS.pubmed).map((p) => ({
      title: p.title, url: p.url, source: "PubMed" as const,
      detail: [p.kind === "Study" ? null : p.kind, p.journal, p.year, p.role === "context" ? "background" : null].filter(Boolean).join(", "),
    })),
    ...read.filter((p) => !p.pmid).slice(0, MAX_LINKS.preprints).map((p) => ({
      title: p.title, url: p.url, source: "Europe PMC" as const,
      detail: [p.kind === "Preprint" ? "Preprint, not yet checked by other scientists" : p.kind, p.journal === "Preprint" ? null : p.journal, p.year].filter(Boolean).join(", "),
    })),
    ...e.trials.slice(0, MAX_LINKS.trials).map((t) => ({ title: t.title, url: t.url, source: "ClinicalTrials.gov" as const, detail: trialDetail(t) })),
    ...e.pages.filter((p) => p.site !== "MedlinePlus").slice(0, 4).map((p) => ({ title: p.title, url: p.url, source: "Health website" as const, detail: p.site })),
  ];
}

/** The quick search for the list: no AI, a few seconds. */
export const quickSearch = (claim: string, deps: ResearchDeps = realDeps(), ms = QUICK_TIME_LIMIT_MS): Promise<Evidence> =>
  research(claim, { ...deps, web: null, fullText: null }, { depth: "quick", ms });

export async function findQuickLinks(claim: string, deps?: ResearchDeps, ms?: number): Promise<QuickLink[]> {
  return linksFrom(await quickSearch(claim, deps, ms));
}

/** A source for the AI to read and summarize: its link, plus the text the AI may use. The text is
 *  never shown to the public. */
export type SourceItem = QuickLink & { id: string; text: string };

/** Most studies the summary reads. The rating reads all of them; the summary is written while someone waits. */
export const MAX_SUMMARY_STUDIES = 24;

/** The sources for the AI summary, from the evidence record. Pure. */
export function sourcesFrom(e: Evidence): SourceItem[] {
  const byId = new Map(e.records.map((r) => [pubmedUrl(r.pmid), r]));
  const text = (r: PubMedRecord) => abstractFor(r);
  const out: Omit<SourceItem, "id">[] = [];
  for (const p of e.pages.filter((x) => x.site === "MedlinePlus")) out.push({ title: p.title, url: p.url, source: "MedlinePlus", detail: "Health topic page", text: p.text });
  for (const p of e.papers.filter((x) => x.read && x.pmid).slice(0, MAX_SUMMARY_STUDIES)) {
    const r = byId.get(p.url);
    if (r) out.push({ title: p.title, url: p.url, source: "PubMed", detail: [p.kind === "Study" ? null : p.kind, p.journal, p.year].filter(Boolean).join(", "), text: text(r) });
  }
  for (const h of e.others) {
    out.push({ title: h.title, url: h.url, source: "Europe PMC", text: h.abstract.slice(0, 3000),
      detail: [h.preprint ? "Preprint, not yet checked by other scientists" : h.kind, h.preprint ? null : h.journal, h.year].filter(Boolean).join(", ") });
  }
  for (const t of e.trials.slice(0, MAX_LINKS.trials)) {
    out.push({ title: t.title, url: t.url, source: "ClinicalTrials.gov", detail: trialDetail(t),
      text: [t.summary ?? t.title, t.design && `Design: ${t.design}.`, t.enrollment && `People: ${t.enrollment}.`, t.population && `Who: ${t.population}.`,
        t.outcomes?.length && `Measures: ${t.outcomes.join("; ")}.`, t.hasResults ? "" : "This trial has not posted results."].filter(Boolean).join(" ") });
  }
  for (const p of e.pages.filter((x) => x.site !== "MedlinePlus").slice(0, 4)) out.push({ title: p.title, url: p.url, source: "Health website", detail: p.site, text: p.text.slice(0, 3000) });
  return out.map((x, i) => ({ ...x, id: `R${i + 1}` }));
}

/** True when a claim names something to search for. */
export const searchable = (claim: string) => quickWords(claim).length >= 2;
