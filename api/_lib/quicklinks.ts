// The direct search: real articles on a claim, found by CODE in the trusted databases themselves,
// with no AI choosing what to look for. Shown to the person first, in a few seconds, before the slow
// AI summary. No AI is used here and nothing here is written by an AI, so it costs nothing and gives
// no rating. The person sees each source's own title and a link to it.
//
// Where it looks (all free official services, no AI):
//   - MedlinePlus (NIH) health topic pages (medlineplus.ts)
//   - PubMed (NLM) studies, reviews and guidelines first (pubmed.ts)
//   - Europe PMC, for PubMed-indexed studies PubMed's own ranking missed, such as Cochrane reviews (europepmc.ts)
//   - ClinicalTrials.gov registered trials testing the claim, as links only (clinicaltrials.ts)
//
// The AI summary that follows reads the PubMed and Europe PMC studies found here (agent.ts,
// findDirectEvidence), so the AI can't leave out a study this search found.
import { FILTERS, esearch, efetch, pubmedUrl, studyTypeFromPubMed, type PubMedRecord } from "./pubmed.js";
import { searchMedlinePlus, type Topic } from "./medlineplus.js";
import { searchEuropePmc, type EuropePmcHit } from "./europepmc.js";
import { searchTrials, type Trial } from "./clinicaltrials.js";
import { claimIdeas, ideasTerm, rankStudies } from "./concepts.js";
import { findTrustedPages, makeWebSearch, type WebPage } from "./websearch.js";

export type QuickLink = {
  title: string; url: string;
  source: "MedlinePlus" | "PubMed" | "Europe PMC" | "ClinicalTrials.gov" | "Health website";
  detail?: string;
};

export type QuickDeps = {
  esearch: (term: string, retmax: number) => Promise<{ count: number; pmids: string[] }>;
  efetch: (pmids: string[]) => Promise<PubMedRecord[]>;
  medlineplus: (term: string, retmax: number) => Promise<Topic[]>;
  /** Left out (as in some tests), that source is skipped. */
  europepmc?: (words: string[], max: number) => Promise<EuropePmcHit[]>;
  trials?: (words: string[], max: number) => Promise<Trial[]>;
  /** The web search of trusted health websites (websearch.ts). Left out or null: skipped. */
  web?: ((claim: string, words: string[]) => Promise<WebPage[]>) | null;
};

const realDeps: QuickDeps = { esearch, efetch, medlineplus: searchMedlinePlus, europepmc: searchEuropePmc, trials: searchTrials };

/** The real searches, plus the trusted-website search when TAVILY_API_KEY (or Brave's key) is set. */
export function sourceDeps(): QuickDeps {
  const search = makeWebSearch();
  return search ? { ...realDeps, web: (claim, words) => findTrustedPages(claim, words, { search }) } : realDeps;
}

/** Most links from each source. */
export const MAX_LINKS = { medlineplus: 2, pubmed: 6, europepmc: 4, trials: 3 } as const;

/** Stays fast: whatever isn't back by then is left out. */
export const QUICK_TIME_LIMIT_MS = 8000;

const STOP = new Set(("the and you your are can for its not too get use how why who does did has had was were will with " +
  "that this from have make makes made cause causes help helps really true is it be do a an of to in on at or by if " +
  "about after any all also always bad good best better more most much many some every each lot lots thing things people " +
  "say says said hear heard someone everyone actually ever never just very than then there they them what when which " +
  "while would could should into over been being").split(" "));

// Everyday words research papers don't use. "kids" finds parenting programs; "children" finds the
// studies. Each is swapped for the word papers use before any search.
const PAPER_WORDS: Record<string, string> = {
  kids: "children", kid: "child", kiddos: "children", toddlers: "toddlers", teens: "adolescents", teen: "adolescent",
  teenagers: "adolescents", teenager: "adolescent", babies: "infants", baby: "infant", moms: "mothers", mom: "mother",
  tummy: "abdominal", belly: "abdominal", pimples: "acne", zits: "acne", veggies: "vegetables", carbs: "carbohydrates",
  meds: "medications", shots: "vaccines", vax: "vaccines", weed: "cannabis", vaping: "e-cigarettes", vapes: "e-cigarettes",
  booze: "alcohol", workout: "exercise", workouts: "exercise", hyper: "hyperactivity",
};

/** The words that say what the claim is about: 3 letters or more, common words left out. Pure. */
export function quickWords(claim: string, max = 5): string[] {
  const words = (claim.toLowerCase().replace(/[’']/g, "").match(/[a-z][a-z0-9-]{2,}/g) ?? []).map((w) => PAPER_WORDS[w] ?? w);
  const kept = [...new Set(words.filter((w) => !STOP.has(w)))].slice(0, max);
  // Everyday questions like "is sugar bad for you" or "are vegetables good" leave one real word once
  // the common words are gone. They're asking about health in general, so search that word with
  // "health" (sugar AND health) instead of finding nothing.
  return kept.length === 1 ? [kept[0], "health"] : kept;
}

/** A page counts only when it names most of the claim's words, so a search on "gum" doesn't bring up gum disease. Pure. */
export function aboutClaim(text: string, words: string[]): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const hits = words.filter((w) => t.includes(` ${w}`)).length;
  return hits >= Math.min(words.length, Math.max(2, Math.ceil(words.length * 0.75)));
}

const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** PMIDs of PubMed studies about the claim: reviews and guidelines first, then any study. Every one
 *  of the claim's words must be in the title or abstract (then its index terms). Dropping a word
 *  brings up unrelated studies, so it never does. */
export async function directPubMedIds(words: string[], deps: Pick<QuickDeps, "esearch">, max: number = MAX_LINKS.pubmed): Promise<string[]> {
  for (const field of ["tiab", "tw"]) {
    const base = words.map((w) => `${w}[${field}]`).join(" AND ");
    const ids: string[] = [];
    for (const filter of [FILTERS.reviews, FILTERS.any]) {
      if (ids.length >= max) break;
      const { pmids } = await deps.esearch(`${base} AND ${filter} AND ${FILTERS.base}`, max);
      for (const p of pmids) if (!ids.includes(p) && ids.length < max) ids.push(p);
    }
    if (ids.length) return ids;
  }
  return [];
}

const studyLink = (r: PubMedRecord): QuickLink => ({
  title: r.title, url: pubmedUrl(r.pmid), source: "PubMed" as const,
  detail: [studyTypeFromPubMed(r.publicationTypes), r.journal, r.year].filter(Boolean).join(", "),
});

async function pubmedLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  const ids = await directPubMedIds(words, deps);
  if (!ids.length) return [];
  const recs = await deps.efetch(ids);
  return recs.filter((r) => r.title).map(studyLink);
}

const epmcType = (h: EuropePmcHit) =>
  h.cochrane ? "Cochrane review"
  : h.pubTypes.some((t) => t.includes("meta-analysis")) ? "Meta-analysis"
  : h.pubTypes.some((t) => t.includes("systematic")) ? "Systematic review"
  : h.pubTypes.some((t) => t.includes("randomized controlled trial")) ? "Randomized trial"
  : h.pubTypes.some((t) => t === "review" || t.includes("review-article")) ? "Review" : null;

async function europePmcLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  if (!deps.europepmc) return [];
  const hits = await deps.europepmc(words, 8);
  // Cochrane reviews first: they pool every good trial on a question.
  return [...hits.filter((h) => h.cochrane), ...hits.filter((h) => !h.cochrane)].map((h) => ({
    title: h.title, url: h.url, source: "Europe PMC" as const,
    detail: [epmcType(h), h.journal, h.year].filter(Boolean).join(", "),
  }));
}

async function trialLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  if (!deps.trials) return [];
  const trials = await deps.trials(words, MAX_LINKS.trials);
  return trials.map((t) => ({
    title: t.title, url: t.url, source: "ClinicalTrials.gov" as const,
    detail: ["Registered trial", t.status, t.hasResults ? "results posted" : null].filter(Boolean).join(", "),
  }));
}

async function medlineLinks(words: string[], deps: QuickDeps): Promise<QuickLink[]> {
  const topics = await deps.medlineplus(words.join(" "), 5);
  return topics
    .filter((t) => aboutClaim(`${t.title} ${t.summary.join(" ")}`, words))
    .slice(0, 2)
    .map((t) => ({ title: t.title, url: t.url, source: "MedlinePlus" as const }));
}

const pmidOf = (url: string) => url.match(/(?:pubmed\.ncbi\.nlm\.nih\.gov|europepmc\.org\/article\/MED)\/(\d+)/)?.[1] ?? null;

/** Real articles on the claim from MedlinePlus, PubMed, Europe PMC and ClinicalTrials.gov, in a few
 *  seconds. A study found by both PubMed and Europe PMC is listed once. Never throws. */
export async function findQuickLinks(claim: string, deps: QuickDeps = realDeps, ms = QUICK_TIME_LIMIT_MS): Promise<QuickLink[]> {
  const words = quickWords(claim);
  if (words.length < 2) return [];
  const [m, p, e, t] = await Promise.all([
    withTimeout(medlineLinks(words, deps), ms, [] as QuickLink[]),
    withTimeout(pubmedLinks(words, deps), ms, [] as QuickLink[]),
    withTimeout(europePmcLinks(words, deps), ms, [] as QuickLink[]),
    withTimeout(trialLinks(words, deps), ms, [] as QuickLink[]),
  ]);
  const seen = new Set(p.map((l) => pmidOf(l.url)).filter(Boolean));
  const extra = e.filter((l) => { const id = pmidOf(l.url); if (!id || seen.has(id)) return false; seen.add(id); return true; })
    .slice(0, MAX_LINKS.europepmc);
  return [...m, ...p, ...extra, ...t];
}

/** Most studies the direct search adds to what the AI reads. Keeps the AI's reading (and cost) small. */
export const MAX_DIRECT_STUDIES = 15;
/** Most studies looked at before keeping the best MAX_DIRECT_STUDIES. Fetching them is one free request. */
const MAX_CANDIDATES = 40;

/** PMIDs for the claim's ideas under any of the names papers use (concepts.ts), best designs first. */
async function ideaPubMedIds(claim: string, deps: Pick<QuickDeps, "esearch">, max: number): Promise<string[]> {
  const ideas = claimIdeas(claim);
  if (ideas.length < 2) return [];
  const ids: string[] = [];
  for (const filter of [FILTERS.reviews, FILTERS.trials, FILTERS.any]) {
    if (ids.length >= max) break;
    const { pmids } = await deps.esearch(ideasTerm(ideas, filter), 10);
    for (const p of pmids) if (!ids.includes(p) && ids.length < max) ids.push(p);
  }
  return ids;
}

/**
 * The studies the direct search finds (PubMed, plus Europe PMC's PubMed-indexed finds), as full
 * PubMed records with abstracts, for the drafter. Code picks the search words from the claim itself,
 * so this doesn't depend on the AI choosing good search words. The best matches are kept
 * (rankStudies). Never throws: [] if every search fails.
 */
export async function findDirectEvidence(claim: string, deps: QuickDeps = realDeps, ms = 15_000): Promise<PubMedRecord[]> {
  const words = quickWords(claim);
  if (words.length < 2) return [];
  const [byIdea, pm, wide, ep] = await Promise.all([
    withTimeout(ideaPubMedIds(claim, deps, 20), ms, [] as string[]),
    withTimeout(directPubMedIds(words, deps), ms, [] as string[]),
    withTimeout(relaxedPubMedIds(quickWords(claim, WIDE_WORDS), deps, 6), ms, [] as string[]),
    deps.europepmc ? withTimeout(deps.europepmc(words, 8), ms, [] as EuropePmcHit[]) : Promise.resolve([] as EuropePmcHit[]),
  ]);
  const cochrane = ep.filter((h) => h.cochrane).map((h) => h.pmid);
  const ids = [...new Set([...cochrane, ...pm, ...byIdea, ...ep.map((h) => h.pmid), ...wide])].slice(0, MAX_CANDIDATES);
  if (!ids.length) return [];
  const records = await withTimeout(deps.efetch(ids), ms, [] as PubMedRecord[]);
  return rankStudies(records, claim, MAX_DIRECT_STUDIES);
}

/** A source for the AI to read and summarize: its link, plus the text the AI may use (an abstract,
 *  a MedlinePlus summary or a trial's own description). The text is never shown to the public. */
export type SourceItem = QuickLink & { id: string; text: string };

/** Most sources of each kind the AI reads for the per-source summaries. */
export const MAX_READ = { medlineplus: 3, pubmed: 10, wider: 10, europepmc: 6, trials: 3, web: 4 } as const;
/** Most sources the AI reads in all. Fewer, better-matched sources make the summary faster and sharper. */
export const MAX_SOURCES = 24;

/** How many of the claim's words the wider searches use. */
const WIDE_WORDS = 6;
const MAX_TEXT = 1200;

/**
 * The wider search, still with no AI: the claim's own words given to PubMed with no field tags, so
 * PubMed's own Automatic Term Mapping adds its subject headings and synonyms (for "dark circles" it
 * also searches its index terms). If that finds little, each word is left out once in turn, so one
 * unusual word ("bags") can't hide every study. Reviews first. Code writes every search.
 */
export async function relaxedPubMedIds(words: string[], deps: Pick<QuickDeps, "esearch">, max: number = MAX_READ.wider): Promise<string[]> {
  const ids: string[] = [];
  const add = (list: string[]) => { for (const p of list) if (!ids.includes(p) && ids.length < max) ids.push(p); };
  const safe = words.filter((w) => /^[a-z0-9-]+$/.test(w));
  if (safe.length < 2) return ids;
  for (const filter of [FILTERS.reviews, FILTERS.any]) {
    if (ids.length >= max) break;
    add((await deps.esearch(`(${safe.join(" ")}) AND ${filter} AND ${FILTERS.base}`, max)).pmids);
  }
  if (ids.length < 4 && safe.length >= 3) {
    for (let i = 0; i < safe.length && ids.length < max; i++) {
      const rest = safe.filter((_, j) => j !== i);
      add((await deps.esearch(`(${rest.join(" ")}) AND ${FILTERS.any} AND ${FILTERS.base}`, 4)).pmids);
    }
  }
  return ids;
}

/** How many of the claim's words a title names. Used to put the closest matches first. */
const titleHits = (title: string, words: string[]) => {
  const t = ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return words.filter((w) => t.includes(` ${w}`)).length;
};

/**
 * Every source the search can find that might be about the claim, with its text, for the AI to read
 * one by one (digest.ts). Wider than the instant list: the AI, not a word match, then decides which
 * ones are really about the claim. Code still does all the searching. Never throws.
 */
export async function collectSources(claim: string, deps: QuickDeps = realDeps, ms = 9_000): Promise<SourceItem[]> {
  const words = quickWords(claim);
  if (words.length < 2) return [];
  const wideWords = quickWords(claim, WIDE_WORDS);
  const none = <T,>() => Promise.resolve([] as T[]);
  // The literal search needs every word of the claim, so a claim with an unusual word ("tea bags")
  // can find nothing. The wider search (relaxedPubMedIds) lets PubMed add its own synonyms and drops
  // one word at a time, so related research is found too. The AI then sorts direct from related.
  // Every search starts at once, including MedlinePlus with fewer words, so nothing waits on another.
  // The trusted-website search runs alongside, every time it's switched on: a database can return
  // plenty of studies that turn out to be off-topic, so their number says little.
  const webPages = deps.web ? withTimeout(deps.web(claim, words), ms, [] as WebPage[]) : Promise.resolve([] as WebPage[]);
  const [topicsFull, topicsShort, pm, ep, trials, widePm] = await Promise.all([
    withTimeout(deps.medlineplus(words.join(" "), 5), ms, [] as Topic[]),
    words.length > 2 ? withTimeout(deps.medlineplus(words.slice(-2).join(" "), 5), ms, [] as Topic[]) : none<Topic>(),
    withTimeout(directPubMedIds(words, deps, MAX_READ.pubmed), ms, [] as string[]),
    deps.europepmc ? withTimeout(deps.europepmc(words, 10), ms, [] as EuropePmcHit[]) : none<EuropePmcHit>(),
    deps.trials ? withTimeout(deps.trials(words, MAX_READ.trials), ms, [] as Trial[]) : none<Trial>(),
    withTimeout(relaxedPubMedIds(wideWords, deps), ms, [] as string[]),
  ]);
  // MedlinePlus with fewer words only when the full set found no page.
  const topics = topicsFull.length ? topicsFull : topicsShort;
  const pmAll = [...new Set([...pm, ...widePm])];
  const allEp = ep;
  const extra = [...allEp.filter((h) => h.cochrane), ...allEp.filter((h) => !h.cochrane)]
    .filter((h) => !pmAll.includes(h.pmid)).slice(0, MAX_READ.europepmc);
  const ids = [...pmAll, ...extra.map((h) => h.pmid)];
  const recs = ids.length ? await withTimeout(deps.efetch(ids), ms, [] as PubMedRecord[]) : [];
  const byId = new Map(recs.map((r) => [r.pmid, r]));
  const out: Omit<SourceItem, "id">[] = [];
  for (const t of topics.slice(0, MAX_READ.medlineplus)) {
    out.push({ title: t.title, url: t.url, source: "MedlinePlus", detail: "Health topic page", text: t.summary.join(" ").slice(0, MAX_TEXT) });
  }
  const studies = pmAll.map((id) => byId.get(id)).filter((r): r is PubMedRecord => Boolean(r?.title && r.abstract));
  // Closest title matches first, keeping PubMed's own order (reviews first) among equals.
  studies.sort((a, b) => titleHits(b.title, words) - titleHits(a.title, words));
  for (const r of studies) out.push({ ...studyLink(r), text: r.abstract.slice(0, MAX_TEXT) });
  for (const h of extra) {
    const r = byId.get(h.pmid);
    if (!r?.abstract) continue;
    out.push({ title: h.title, url: h.url, source: "Europe PMC", detail: [epmcType(h), h.journal, h.year].filter(Boolean).join(", "), text: r.abstract.slice(0, MAX_TEXT) });
  }
  for (const t of trials) {
    out.push({
      title: t.title, url: t.url, source: "ClinicalTrials.gov",
      detail: ["Registered trial", t.status, t.hasResults ? "results posted" : null].filter(Boolean).join(", "),
      text: (t.summary ?? t.title).slice(0, MAX_TEXT),
    });
  }
  // Pages from trusted health websites (code wrote the search, never the AI). Always kept: the cap
  // below only trims the database results.
  const have = new Set(out.map((x) => x.url));
  const web: Omit<SourceItem, "id">[] = (await webPages).filter((x) => !have.has(x.url)).slice(0, MAX_READ.web)
    .map((p) => ({ title: p.title, url: p.url, source: "Health website" as const, detail: p.site, text: p.text.slice(0, MAX_TEXT) }));
  return [...capSources(out, words, MAX_SOURCES - web.length), ...web].map((x, i) => ({ ...x, id: `R${i + 1}` }));
}

/** At most MAX_SOURCES: the closest title matches are kept, in their original order. Pure. */
export function capSources<T extends { title: string }>(list: T[], words: string[], max = MAX_SOURCES): T[] {
  if (list.length <= max) return list;
  const keep = new Set(list.map((x, i) => ({ i, hits: titleHits(x.title, words) }))
    .sort((a, b) => b.hits - a.hits || a.i - b.i).slice(0, max).map((x) => x.i));
  return list.filter((_, i) => keep.has(i));
}
