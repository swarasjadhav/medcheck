// The research engine: one search, one evidence record. The article list, the AI summary, the rating and
// the nightly re-check all start here, so they can't be based on different studies.
//
//   1. Discover   many searches written by code, in PubMed, Europe PMC, ClinicalTrials.gov, MedlinePlus
//                 (and OpenAlex and trusted websites when their keys are set), a page at a time.
//   2. Normalize  PMID, PMCID and DOI in one form.
//   3. Merge      the same paper from two databases becomes one. Similar titles alone never merge.
//   4. Screen     code scores how much of the claim each paper names, and says why one is left out.
//   5. Classify   review, trial, observational, lab, animal, guideline, preprint and so on.
//   6. Read       the best papers, whole abstracts, plus open full text where an abstract is thin.
//
// Every database reports how its search went. A failure is never "no studies": the record says which
// database failed, and nothing is rated until PubMed and Europe PMC have both answered.
//
// The AI may suggest other names for the claim's ideas (terms.ts). It never writes or runs a search.
import {
  FILTERS, addedSince, cleanPhrases, efetch as realEfetch, esearch as realEsearch, esearchPaged, failureOf, similarPapers, subjectHeadings,
  isRetracted, pubmedUrl, studyTypeFromPubMed, type Heading, type Notice, type PubMedRecord, type SearchFailure,
} from "./pubmed.js";
import { citationCounts, fetchFullText, searchEuropePmcWide, wideQuery, type WideHit } from "./europepmc.js";
import { trialsFor, trialsTerm, type Trial } from "./clinicaltrials.js";
import { searchMedlinePlus, type Topic } from "./medlineplus.js";
import { openAlexKey, searchOpenAlex } from "./openalex.js";
import { aboutAttitudes, claimIdeas, ideasNamed, ideasTerm, madeMaterial, otherPatients, withHeadings, type Vocabulary } from "./concepts.js";
import { aboutClaim, quickWords } from "./words.js";
import { findTrustedPages, lastWebSearchOk, makeWebSearch, type WebPage } from "./websearch.js";

export type Database = "PubMed" | "Europe PMC" | "ClinicalTrials.gov" | "MedlinePlus" | "OpenAlex" | "Trusted health websites";
export type DatabaseStatus = {
  name: Database;
  /** ok: every search answered. partial: some did. failed: none did. */
  status: "ok" | "partial" | "failed";
  /** Why, when it isn't ok. */
  problem?: SearchFailure;
  searches: number;
  /** Records the searches brought back. */
  found: number;
  /** Some searches matched more records than we take, so the least close matches weren't fetched. */
  cut_off?: boolean;
};
/** found: records taken. matched: how many the database has for this search, when it says. */
export type QueryLog = { database: Database; why: string; query: string; found: number | null; matched?: number; problem?: SearchFailure };

export type StudyKind =
  | "Meta-analysis" | "Systematic review" | "Guideline" | "Randomized trial" | "Clinical trial" | "Observational study"
  | "Case report" | "Lab study" | "Animal study" | "Review" | "Editorial or letter" | "Preprint" | "Study";

/** direct: tests the claim. context: helps explain it. off: not used. Conflicting studies are direct
 *  studies that disagree with most of the others; they are marked after the AI has read them. */
export type Role = "direct" | "context" | "off";

export type Paper = {
  /** pmid:…, doi:… or epmc:… */
  key: string;
  pmid?: string; pmcid?: string; doi?: string;
  title: string; journal: string; year: number | null; url: string;
  kind: StudyKind;
  foundIn: Database[];
  /** 0 to 100: how much of the claim the title and abstract name. Not a measure of quality. */
  relevance: number;
  role: Role;
  /** Why it wasn't used, in plain words. */
  excluded?: string;
  text: "full text" | "abstract" | "none";
  notice?: Notice;
  /** How many later papers cite it, when Europe PMC says. Never part of a rating. */
  cited?: number;
  /** True when it was in the set the AI read and code rated from. */
  read: boolean;
  /** What the AI readers found, filled in later. */
  finding?: string;
  /** Agrees or disagrees with most of the direct studies. Filled in later. */
  conflicting?: boolean;
};

export type Coverage = {
  /** Records the databases sent back, before duplicates were removed. */
  discovered: number;
  duplicates: number;
  screened: number;
  /** Found past the limit on how many records one claim may fetch. */
  over_limit: number;
  /** Named enough of the claim to be worth reading. */
  relevant: number;
  /** Given to the AI readers. */
  read: number;
  full_text: number;
  left_out: { reason: string; count: number }[];
};

export type EvidencePage = { title: string; url: string; site: string; quotes: string[]; text: string };

export type Evidence = {
  claim: string;
  /** The claim's ideas, each with the names searched for. */
  ideas: string[][];
  terms?: Terms;
  queries: QueryLog[];
  databases: DatabaseStatus[];
  /** False when PubMed or Europe PMC couldn't be searched properly. Then nothing is rated. */
  complete: boolean;
  coverage: Coverage;
  papers: Paper[];
  trials: Trial[];
  /** MedlinePlus topics and trusted website pages. */
  pages: EvidencePage[];
  searched_at: string;
  evaluated_at?: string;
  /** The PubMed studies to read, best first, with their abstracts. Never sent to the app or saved. */
  records: PubMedRecord[];
  /** Preprints and papers outside PubMed the summary may mention as background. Never rated. */
  others: (WideHit & { kind: StudyKind })[];
};

/** Other names the AI suggested, cleaned by code. Every list may be empty. */
export type Terms = { question?: string; exposure: string[]; outcome: string[]; mechanisms: string[]; factors: string[] };

const NUMBER = (name: string, fallback: number, min: number, max: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && process.env[name]?.trim() ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
};
/** The search's limits. Each can be changed in Vercel; see docs/research-engine.md. */
export const limits = () => ({
  /** Most PubMed records fetched and screened for one claim. */
  records: NUMBER("RESEARCH_MAX_RECORDS", 500, 50, 1000),
  /** Most searches of PubMed for one claim. */
  searches: NUMBER("RESEARCH_MAX_SEARCHES", 16, 4, 40),
  /** Most studies the AI reads. This is what costs money. */
  read: NUMBER("RESEARCH_MAX_READ", 40, 8, 60),
});

export type ResearchDeps = {
  esearch: (term: string, retmax: number, retstart?: number) => Promise<{ count: number; pmids: string[] }>;
  efetch: (pmids: string[]) => Promise<PubMedRecord[]>;
  /** PubMed's subject headings for the claim's words, and its lists of similar papers. */
  headings?: (names: string[]) => Promise<Heading[]>;
  similar?: (pmids: string[]) => Promise<string[]>;
  /** How many later papers cite each of these. */
  citations?: (pmids: string[]) => Promise<Map<string, number>>;
  europepmc: (query: string, max: number, order?: "best" | "cited") => Promise<{ count: number; hits: WideHit[] }>;
  trials: (term: string, max: number) => Promise<Trial[]>;
  medlineplus: (term: string, retmax: number) => Promise<Topic[]>;
  /** null: no key, so it isn't searched and isn't listed. */
  openalex: ((words: string, max: number) => Promise<string[]>) | null;
  web: ((claim: string, words: string[]) => Promise<WebPage[]>) | null;
  fullText: ((pmcid: string) => Promise<string | null>) | null;
};

export function realDeps(): ResearchDeps {
  const web = makeWebSearch();
  return {
    esearch: realEsearch, efetch: realEfetch, headings: subjectHeadings, similar: similarPapers, citations: citationCounts, europepmc: searchEuropePmcWide, trials: trialsFor, medlineplus: searchMedlinePlus,
    openalex: openAlexKey() ? searchOpenAlex : null,
    // The web search answers [] both when it fails and when it finds nothing, so ask it which.
    web: web ? async (claim, words) => {
      const pages = await findTrustedPages(claim, words, { search: web });
      if (!pages.length && !lastWebSearchOk()) throw new Error("The web search didn't answer");
      return pages;
    } : null,
    fullText: fetchFullText,
  };
}

export type ResearchOptions = {
  /** quick: the article list, a few seconds, no AI. full: for the summary and the rating. */
  depth?: "quick" | "full";
  terms?: Terms | null;
  /** Only records the databases added on or after this day (YYYY-MM-DD). For the nightly re-check. */
  since?: string;
  /** Stop waiting for a database after this long. */
  ms?: number;
};

const deadline = <T,>(p: Promise<T>, until: number): Promise<T> => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error("The search took too long"), { name: "TimeoutError" })), Math.max(0, until - Date.now()));
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/** Suggested names, kept only if they are plain words. Pure. */
export function cleanTerms(t: Partial<Record<keyof Terms, unknown>> | null | undefined): Terms | null {
  if (!t) return null;
  const out: Terms = { exposure: cleanPhrases(t.exposure), outcome: cleanPhrases(t.outcome), mechanisms: cleanPhrases(t.mechanisms), factors: cleanPhrases(t.factors) };
  const q = String(t.question ?? "").replace(/\s+/g, " ").trim();
  if (q) out.question = q.slice(0, 200);
  return out.exposure.length && out.outcome.length ? out : null;
}

type Planned = { why: string; term: string; max: number };
const group = (names: string[]) => names.map((n) => (n.includes(" ") && !/^".*"$/.test(n) ? `(${n.split(" ").map((w) => `"${w}"[tiab]`).join(" AND ")})` : `"${n}"[tiab]`)).join(" OR ");
const pair = (a: string[], b: string[]) => `(${group(a)}) AND (${group(b)})`;
/** ideasTerm with the wide filter: any language, abstract or not. */
const wideTerm = (ideas: string[][], filter = "") =>
  `${ideas.map((names) => `(${names.map((n) => `"${n}"[tiab]`).join(" OR ")})`).join(" AND ")}${filter ? ` AND ${filter}` : ""} ${FILTERS.wide}`;

/** The first round of PubMed searches, most useful first. Pure, so tests can read them. */
export function planSearches(claim: string, ideas: string[][], terms: Terms | null, depth: "quick" | "full", v: Vocabulary | null = null): Planned[] {
  const full = depth === "full";
  // The ideas PubMed has a heading or a list of names for. The rest are everyday words papers may not use.
  const firm = v?.loose.length ? ideas.filter((_, i) => !v.loose.includes(i)) : ideas;
  // Searching the headings finds papers filed under an idea that never use the claim's word for it.
  const filed = v && v.headings.some((h) => h.length)
    ? ideas.flatMap((names, i) => v.loose.includes(i) ? [] : [`(${[...names.map((n) => `"${n}"[tiab]`), ...[...v.headings[i], ...v.wider[i]].map((h) => `"${h}"[mh]`)].join(" OR ")})`]).join(" AND ") : null;
  const words = quickWords(claim, 6).filter((w) => /^[a-z0-9-]+$/.test(w));
  const plan: Planned[] = [
    { why: "The claim's ideas, under any of their names", term: wideTerm(ideas), max: full ? 300 : 100 },
    { why: "Reviews and guidelines", term: ideasTerm(ideas, FILTERS.reviews), max: full ? 60 : 30 },
    // No field tags: PubMed adds its own subject headings (MeSH) and synonyms.
    ...(words.length >= 2 ? [{ why: "PubMed's own subject headings (MeSH) for the claim's words", term: `(${words.join(" ")}) ${FILTERS.wide}`, max: full ? 100 : 60 }] : []),
    ...(filed ? [
      { why: "PubMed's subject headings (MeSH) for each idea", term: `${filed} ${FILTERS.wide}`, max: full ? 100 : 60 },
      { why: "Reviews, by subject heading", term: `${filed} AND ${FILTERS.reviews} ${FILTERS.wide}`, max: 40 },
    ] : []),
    ...(firm.length < ideas.length ? [{ why: "Without the claim's everyday words", term: wideTerm(firm), max: 60 }] : []),
    { why: "Studies that found no effect", term: wideTerm(firm, FILTERS.noEffect), max: full ? 60 : 20 },
    { why: "Cochrane reviews", term: wideTerm(firm.slice(0, 2), FILTERS.cochrane), max: 20 },
    { why: "Controlled trials", term: ideasTerm(firm, FILTERS.controlled), max: full ? 60 : 20 },
  ];
  if (terms) {
    const main = pair(terms.exposure, terms.outcome);
    plan.push(
      { why: "Scientific names for the claim's ideas", term: `${main} ${FILTERS.wide}`, max: 100 },
      { why: "Reviews, by scientific names", term: `${main} AND ${FILTERS.reviews} ${FILTERS.wide}`, max: 40 },
      { why: "Studies that found no effect, by scientific names", term: `${main} AND ${FILTERS.noEffect} ${FILTERS.wide}`, max: 40 },
      ...(terms.mechanisms.length ? [{ why: "How it could work", term: `${pair(terms.exposure, terms.mechanisms)} ${FILTERS.wide}`, max: 30 }] : []),
      ...(terms.factors.length ? [{ why: "What could change the result", term: `${pair(terms.outcome, terms.factors)} AND (${group(terms.exposure)}) ${FILTERS.wide}`, max: 30 }] : []),
    );
  }
  return plan;
}

/** Below this many studies, search again with one idea left out at a time. */
const THIN = 25;

const LAB = /\b(in vitro|ex vivo|bovine|cell lines?|cultured cells|extracted (human )?(teeth|molars|premolars|incisors)|specimens|immersed|petri)\b/i;
const ANIMAL = /\b(mice|mouse|rats?|murine|rabbits?|zebrafish|piglets?|dogs|hamsters?|drosophila|fruit fl(y|ies)|c\. elegans|caenorhabditis|nematodes?|killifish|nothobranchius|(spider )?mites?|honeybees?|yeast)\b/i;

/** What kind of paper it is: PubMed's own label first, then plain words in the abstract. Pure. */
export function kindOf(types: string[], text: string, preprint = false): StudyKind {
  if (preprint) return "Preprint";
  const t = types.map((x) => x.toLowerCase());
  const label = studyTypeFromPubMed(types) as StudyKind | null;
  // PubMed tags some follow-up studies of a trial's volunteers as trials. A title that calls itself a cohort is one.
  const title = text.split(/[.?!]\s/)[0];
  if (label && /trial/i.test(label) && /\b(cohort|case-control|cross-sectional)\b/i.test(title) && !/randomi[sz]|\btrials?\b/i.test(title)) return "Observational study";
  if (label && label !== "Review") return label;
  if (t.some((x) => /systematic.review/.test(x)) || /\bsystematic review\b/i.test(text.slice(0, 300))) return "Systematic review";
  if (label) return label;
  if (t.some((x) => x.includes("review-article"))) return "Review";
  if (ANIMAL.test(text) && !/\b(patients|participants|volunteers|men|women|children|adults)\b/i.test(text)) return "Animal study";
  if (LAB.test(text) && !/\b(patients|participants|volunteers)\b/i.test(text)) return "Lab study";
  if (/\b(cohort|cross-sectional|case-control|questionnaire|survey)\b/i.test(text)) return "Observational study";
  return "Study";
}
const KIND_POINTS: Partial<Record<StudyKind, number>> = {
  "Meta-analysis": 16, "Systematic review": 14, Guideline: 14, "Randomized trial": 10, "Clinical trial": 6, "Observational study": 4,
  "Editorial or letter": -10, "Case report": -4, "Animal study": -20,
};

type Screened = { relevance: number; role: Role; excluded?: string };
/** How much of the claim a paper names, and whether it's worth reading. `fill`: little was found, so a
 *  paper about the claim's outcome alone may be read as background. Pure. */
export function screen(p: { title: string; abstract: string; kind: StudyKind; retracted: boolean; headings?: string[] }, claim: string, ideas: string[][], terms: Terms | null, hits = 1, opts: { fill?: boolean; cited?: number; vocabulary?: Vocabulary | null } = {}): Screened {
  // A paper's subject headings say what it is about in PubMed's words, so they count like its abstract.
  const text = `${p.title} ${p.abstract} ${(p.headings ?? []).join(" . ")}`;
  const v = opts.vocabulary ?? null, firstFirm = Math.max(0, ideas.findIndex((_, i) => !v?.loose.includes(i)));
  const inText = ideasNamed(text, ideas), inTitle = ideasNamed(p.title, ideas);
  const sci = terms ? [terms.exposure, terms.outcome] : [];
  const sciText = ideasNamed(text, sci), sciTitle = ideasNamed(p.title, sci);
  const n = Math.max(1, ideas.length);
  // Naming a way it could work, next to the thing or the outcome, makes a paper background.
  const helps = terms ? ideasNamed(text, [[...terms.mechanisms, ...terms.factors]]).length > 0 : false;
  const share = Math.max(inText.length / n, sci.length ? sciText.length / 2 : 0);
  // A wider name in the title ("chocolate" for "dark chocolate") counts for half.
  const wideTitle = opts.vocabulary ? ideasNamed(p.title, opts.vocabulary.wider).filter((i) => !inTitle.includes(i)).length / 2 : 0;
  const titleShare = Math.max((inTitle.length + wideTitle) / n, sci.length ? sciTitle.length / 2 : 0);
  // Named in full matters most, then the kind of study, then being found often and cited often.
  let relevance = 32 * share + 40 * titleShare + (KIND_POINTS[p.kind] ?? 0) + Math.min(6, hits) + Math.min(10, 3 * Math.log10(1 + (opts.cited ?? 0)));
  const material = madeMaterial(p.title, claim), patients = otherPatients(p.title, claim);
  if (material || patients) relevance -= 35;
  if (aboutAttitudes(p.title, claim)) relevance -= 25;
  relevance = Math.round(Math.max(0, Math.min(100, relevance)));
  const off = (excluded: string): Screened => ({ relevance, role: "off", excluded });
  if (p.retracted) return off("Retracted: the journal withdrew it");
  if (!p.abstract) return off("No abstract to read, only a title");
  // The thing the claim is about and what it's said to do both have to be there: a paper on green tea
  // alone says nothing about dark circles.
  const wide = v ? ideasNamed(text, v.wider) : [];
  const thing = !ideas.length || inText.includes(firstFirm) || wide.includes(firstFirm) || sciText.includes(0);
  const outcome = inText.some((i) => i > firstFirm) || wide.some((i) => i > firstFirm) || sciText.includes(1);
  const outcomeInTitle = inTitle.includes(ideas.length - 1) || sciTitle.includes(1);
  const all = share >= 0.99, near = Math.max(share, new Set([...inText, ...wide, ...(v?.loose ?? [])]).size / n) >= 0.5 && thing && outcome;
  const background = helps && (outcomeInTitle || (thing && inTitle.includes(firstFirm)));
  if (!all && !near && !background && !(opts.fill && outcomeInTitle && ideas.length > 1)) return off("Names too little of the claim");
  if (material) return off("Tests a man-made material, not people's own bodies");
  if (patients) return off("Only about patients the claim doesn't mention");
  if (p.kind === "Editorial or letter") return off("An editorial or letter, not a study");
  // An animal study can explain, but it never tests a claim about people.
  return { relevance, role: all && p.kind !== "Animal study" ? "direct" : "context" };
}

const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Papers outside PubMed that aren't already in the list. The same PMID, PMCID or DOI is the same paper.
 *  A title alone never is, except a preprint whose full title and first author match a published paper
 *  (that is its published version). Pure. */
export function newPapers(hits: WideHit[], records: PubMedRecord[]): { fresh: WideHit[]; duplicates: number } {
  const ids = new Set(records.flatMap((r) => [r.pmid, r.pmcid, r.doi].filter(Boolean) as string[]));
  const published = new Set(records.filter((r) => r.firstAuthor).map((r) => `${titleKey(r.title)}|${r.firstAuthor!.toLowerCase()}`));
  const fresh: WideHit[] = [];
  let duplicates = 0;
  for (const h of hits) {
    const mine = [h.pmid, h.pmcid, h.doi, `epmc:${h.id}`].filter(Boolean) as string[];
    const twin = `${titleKey(h.title)}|${(h.firstAuthor ?? "").toLowerCase()}`;
    if (mine.some((x) => ids.has(x)) || (h.preprint && h.firstAuthor && titleKey(h.title).length >= 30 && published.has(twin))) { duplicates++; continue; }
    mine.forEach((x) => ids.add(x));
    fresh.push(h);
  }
  return { fresh, duplicates };
}

/** True when an abstract leaves out what the study found, so its open full text is worth reading. */
const thinAbstract = (r: PubMedRecord) => r.abstract.length < 700 && !(r.sections ?? []).some((s) => /RESULT|CONCLUSION/.test(s.label));
const MAX_FULL_TEXT = 4;

export async function research(claim: string, deps: ResearchDeps = realDeps(), opts: ResearchOptions = {}): Promise<Evidence> {
  const depth = opts.depth ?? "full";
  const cap = limits();
  const ms = opts.ms ?? (depth === "quick" ? 12_000 : 40_000);
  // The last part of the time is kept for fetching what the searches found.
  const end = Date.now() + ms, searchEnd = Date.now() + ms * 0.6;
  let ideas = claimIdeas(claim);
  const terms = opts.terms ?? null;
  const words = quickWords(claim);
  const queries: QueryLog[] = [];
  const empty: Evidence = {
    claim, ideas, ...(terms ? { terms } : {}), queries, databases: [], complete: true,
    coverage: { discovered: 0, duplicates: 0, screened: 0, over_limit: 0, relevant: 0, read: 0, full_text: 0, left_out: [] },
    papers: [], trials: [], pages: [], searched_at: new Date().toISOString(), records: [], others: [],
  };
  if (ideas.length < 2) return empty;

  /** Runs one search, writes it down, and returns null (not []) when it failed. */
  const run = async <T,>(database: Database, why: string, query: string, go: () => Promise<T>, size: (v: T) => number, until = searchEnd, matched?: (v: T) => number): Promise<T | null> => {
    const entry: QueryLog = { database, why, query, found: null };
    queries.push(entry);
    try {
      const v = await deadline(go(), until);
      entry.found = size(v);
      if (matched && matched(v) >= entry.found) entry.matched = matched(v);
      return v;
    } catch (e) {
      entry.problem = failureOf(e);
      return null;
    }
  };

  const hitCount = new Map<string, number>();
  let discovered = 0;
  const order: string[] = [];
  const note = (ids: string[]) => {
    for (const id of ids) {
      if (!hitCount.has(id)) order.push(id);
      hitCount.set(id, (hitCount.get(id) ?? 0) + 1);
    }
  };
  const pubmed = async (p: Planned) => {
    const term = opts.since ? `${p.term} AND ${addedSince(opts.since)}` : p.term;
    const r = await run("PubMed", p.why, term, () => esearchPaged(term, p.max, deps.esearch), (v) => v.pmids.length, searchEnd, (v) => v.count);
    discovered += r?.pmids.length ?? 0;
    return r?.pmids ?? [];
  };

  // First ask PubMed what it calls these things. No answer changes nothing: the search still runs.
  const asked = ideas.map((names) => names[0]);
  const found = deps.headings ? await run("PubMed", "PubMed's names for the claim's ideas", asked.join("; "), () => deps.headings!(asked), (v) => v.length, Math.min(searchEnd, Date.now() + 4000)) : null;
  const vocabulary = withHeadings(ideas, found, claim);
  ideas = empty.ideas = vocabulary.ideas;
  const firm = ideas.filter((_, i) => !vocabulary.loose.includes(i));

  const plan = planSearches(claim, ideas, terms, depth, vocabulary).slice(0, cap.searches);
  const wide = [firm, ...(terms ? [[terms.exposure, terms.outcome]] : [])];
  const pubmedRounds = async () => {
    const lists = await Promise.all(plan.map(pubmed));
    // Interleaved, best searches first, so one long list can't push out the reviews.
    const deep = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < deep; i++) for (const l of lists) if (l[i]) note([l[i]]);
    // Little found: leave one idea out at a time. Stop as soon as a search adds almost nothing new.
    if (order.length < THIN && ideas.length >= 3 && !opts.since) {
      let left = Math.min(ideas.length, cap.searches - plan.length, depth === "quick" ? 2 : 4);
      for (let i = ideas.length - 1; i > 0 && left > 0 && order.length < THIN && Date.now() < searchEnd; i--, left--) {
        note(await pubmed({ why: "Fewer ideas, because little was found", term: wideTerm(ideas.filter((_, j) => j !== i)), max: 40 }));
      }
    }
    // Still thin: what else has been tried for the same outcome, as background only.
    if (order.length < THIN && ideas.length >= 2 && !opts.since && Date.now() < searchEnd) {
      note(await pubmed({ why: "The outcome alone, for background, because little was found", term: wideTerm(ideas.slice(-1), FILTERS.any), max: 40 }));
    }
  };
  const [, epmc, famous, trials, topicsAll, alex, web] = await Promise.all([
    pubmedRounds(),
    Promise.all(wide.map((g, i) => run("Europe PMC", i ? "Scientific names for the claim's ideas" : "The claim's ideas, under any of their names",
      wideQuery(g, opts.since), () => deps.europepmc(wideQuery(g, opts.since), depth === "quick" ? 60 : 100), (v) => v.hits.length, searchEnd, (v) => v.count))),
    // The papers other researchers cite most: often the large trial or review a claim turns on.
    opts.since ? null : run("Europe PMC", "The most cited papers on the claim's ideas", wideQuery(firm), () => deps.europepmc(wideQuery(firm), 40, "cited"), (v) => v.hits.length),
    opts.since ? null : run("ClinicalTrials.gov", "Registered trials of the claim's ideas", trialsTerm(ideas), () => deps.trials(trialsTerm(ideas), 50), (v) => v.length),
    opts.since ? null : run("MedlinePlus", "Health topic pages", words.join(" "), async () => {
      const all = await deps.medlineplus(words.join(" "), 5);
      return all.length || words.length <= 2 ? all : deps.medlineplus(words.slice(-2).join(" "), 5);
    }, (v) => v.length),
    deps.openalex && !opts.since ? run("OpenAlex", "Related papers", words.join(" "), () => deps.openalex!(words.join(" "), 50), (v) => v.length) : null,
    deps.web && !opts.since && depth === "full" ? run("Trusted health websites", "Pages from health organizations", claim, () => deps.web!(claim, words), (v) => v.length, end) : null,
  ]);
  if (alex) { discovered += alex.length; note(alex); }

  // Papers only Europe PMC found that are in PubMed are read from PubMed, like the rest.
  const wideHits = [...epmc, famous].flatMap((x) => x?.hits ?? []);
  const cited = new Map(wideHits.flatMap((h) => (h.pmid && h.cited ? [[h.pmid, h.cited] as const] : [])));
  discovered += wideHits.length;
  const have = new Set(order);
  const extra = [...new Set([...(famous?.hits ?? []), ...wideHits].flatMap((h) => (h.pmid && !have.has(h.pmid) ? [h.pmid] : [])))];
  for (const h of wideHits) if (h.pmid && have.has(h.pmid)) hitCount.set(h.pmid, hitCount.get(h.pmid)! + 1);
  const room = depth === "quick" ? Math.min(200, cap.records) : cap.records;
  const ids = [...order.slice(0, room - Math.min(extra.length, 60)), ...extra.slice(0, 60)];
  let fetchFailed: SearchFailure | null = null;
  let records = ids.length ? await deadline(deps.efetch(ids), end).catch((e) => { fetchFailed = failureOf(e); return [] as PubMedRecord[]; }) : [];

  const screenOne = (r: PubMedRecord, extraOpts = {}) => screen({ title: r.title, abstract: r.abstract, headings: r.headings, kind: kindOf(r.publicationTypes, `${r.title} ${r.abstract}`), retracted: isRetracted(r) },
    claim, ideas, terms, hitCount.get(r.pmid), { vocabulary, ...extraOpts });
  // Second round: what PubMed lists as similar to the best matches so far.
  let similar: string[] = [];
  if (deps.similar && records.length && !opts.since && Date.now() < searchEnd + ms * 0.1) {
    const seeds = records.map((r) => ({ r, s: screenOne(r) })).filter((x) => x.s.role !== "off")
      .sort((a, b) => Number(b.s.role === "direct") - Number(a.s.role === "direct") || b.s.relevance - a.s.relevance).slice(0, 6).map((x) => x.r.pmid);
    const got = seeds.length ? await run("PubMed", "Papers PubMed lists as similar to the best matches", seeds.join(", "), () => deps.similar!(seeds), (v) => v.length, end - ms * 0.15) : null;
    discovered += got?.length ?? 0;
    const known = new Set([...order, ...extra]);
    similar = (got ?? []).filter((id) => !known.has(id)).slice(0, 80);
    const more = similar.length ? await deadline(deps.efetch(similar), end).catch(() => { queries.at(-1)!.problem = "unavailable"; return [] as PubMedRecord[]; }) : [];
    records = [...records, ...more];
  }

  const unique = new Set([...order, ...extra, ...similar]).size;
  const { fresh } = newPapers(wideHits.filter((h) => !h.pmid), records);
  const outside = fresh.slice(0, 60);
  const inEpmc = new Set(wideHits.flatMap((h) => h.pmid ?? []));

  // How often the papers that name the claim are cited, for the ones the searches didn't say.
  const unsaid = records.filter((r) => !cited.has(r.pmid) && screenOne(r).role !== "off").map((r) => r.pmid).slice(0, 200);
  if (depth === "full" && deps.citations && unsaid.length && Date.now() < end - ms * 0.1) {
    const got = await run("Europe PMC", "How often the papers found are cited, to choose what to read first", `${unsaid.length} papers`, () => deps.citations!(unsaid), (v) => v.size, end - ms * 0.05);
    got?.forEach((n, id) => cited.set(id, n));
  }

  // Screen every record.
  const papers: Paper[] = records.map((r) => {
    const kind = kindOf(r.publicationTypes, `${r.title} ${r.abstract}`);
    const s = screenOne(r, { cited: cited.get(r.pmid) });
    return {
      key: `pmid:${r.pmid}`, pmid: r.pmid, ...(r.pmcid ? { pmcid: r.pmcid } : {}), ...(r.doi ? { doi: r.doi } : {}),
      title: r.title, journal: r.journal.split(" : ")[0], year: r.year, url: pubmedUrl(r.pmid), kind,
      foundIn: [...(have.has(r.pmid) || !inEpmc.has(r.pmid) ? ["PubMed" as const] : []), ...(inEpmc.has(r.pmid) ? ["Europe PMC" as const] : [])],
      ...(cited.has(r.pmid) ? { cited: cited.get(r.pmid) } : {}),
      ...s, text: r.abstract ? "abstract" : "none", ...(r.notice ? { notice: r.notice } : {}), read: false,
    };
  });
  for (const h of outside) {
    const kind = kindOf(h.pubTypes, `${h.title} ${h.abstract}`, h.preprint);
    const s = screen({ title: h.title, abstract: h.abstract, kind, retracted: h.withdrawn }, claim, ideas, terms, 1, { vocabulary, cited: h.cited });
    papers.push({
      key: h.doi ? `doi:${h.doi}` : `epmc:${h.id}`, ...(h.pmcid ? { pmcid: h.pmcid } : {}), ...(h.doi ? { doi: h.doi } : {}),
      title: h.title, journal: h.journal || (h.preprint ? "Preprint" : ""), year: h.year, url: h.url, kind, foundIn: ["Europe PMC"],
      ...s, text: h.abstract ? "abstract" : "none", read: false,
    });
  }
  // Little names the whole claim: a few papers about its outcome alone are read as background.
  const abstracts = new Map([...records.map((r) => [pubmedUrl(r.pmid), r.abstract] as const), ...outside.map((h) => [h.url, h.abstract] as const)]);
  if (papers.filter((p) => p.role !== "off").length < 8) {
    const fill = papers.filter((p) => p.role === "off").flatMap((p) => {
      const s = screen({ title: p.title, abstract: abstracts.get(p.url) ?? "", kind: p.kind, retracted: p.notice?.kind === "retracted" }, claim, ideas, terms, 1, { fill: true, vocabulary });
      return s.role === "off" ? [] : [{ p, s }];
    }).sort((a, b) => b.s.relevance - a.s.relevance).slice(0, 10);
    for (const { p, s } of fill) { delete p.excluded; Object.assign(p, s, { role: "context" }); }
  }
  papers.sort((a, b) => b.relevance - a.relevance);

  // What the AI reads: the best matches, with a few places kept for studies that found no effect.
  // Papers that name the whole claim go first unless a background one is a clearly better match.
  const worth = (p: Paper) => p.relevance + (p.role === "direct" ? 12 : 0);
  const wanted = papers.filter((p) => p.role !== "off").sort((a, b) => worth(b) - worth(a));
  const byId = new Map(records.map((r) => [r.pmid, r]));
  const none = wanted.filter((p) => p.pmid && /no (significant )?(effect|association|difference)|not associated|did not (improve|increase|reduce)|inconsistent/i.test(byId.get(p.pmid)!.abstract)).slice(0, 5);
  const inPubMed = wanted.filter((p) => p.pmid);
  // And a few for Cochrane reviews and other reviews that name the claim's subject in the title: one of
  // them often answers the claim, but in words a match on the claim's own words ranks low.
  const first = Math.max(0, ideas.findIndex((_, i) => !vocabulary.loose.includes(i)));
  const named = (p: Paper) => ideasNamed(p.title, ideas).includes(first) || ideasNamed(p.title, vocabulary.wider).includes(first);
  const cochrane = inPubMed.filter((p) => /^cochrane database/i.test(p.journal) && named(p)).slice(0, 4);
  const reviews = inPubMed.filter((p) => REVIEWS.includes(p.kind) && named(p)).slice(0, 12);
  // Being cited a lot doesn't make a paper right. It only earns it a place among the papers read.
  const landmark = inPubMed.filter((p) => p.cited && ideasNamed(p.title, ideas).length > 0).sort((a, b) => b.cited! - a.cited!).slice(0, 6);
  const kept = [...new Set([...cochrane, ...reviews, ...landmark, ...none])];
  const picked = new Set(kept);
  for (const p of inPubMed) { if (picked.size >= cap.read) break; picked.add(p); }
  const others = wanted.filter((p) => !p.pmid).slice(0, 4);
  for (const p of [...picked, ...others]) p.read = true;
  for (const p of wanted) if (!p.read) p.excluded = "Better matches were read first";
  const toRead = papers.filter((p) => p.read && p.pmid).map((p) => byId.get(p.pmid!)!);

  if (depth === "full" && deps.fullText) {
    await Promise.all(toRead.filter((r) => r.pmcid && thinAbstract(r)).slice(0, MAX_FULL_TEXT).map(async (r) => {
      const t = await deadline(deps.fullText!(r.pmcid!), end).catch(() => null);
      if (!t) return;
      r.fullText = t;
      papers.find((p) => p.pmid === r.pmid)!.text = "full text";
    }));
  }

  const databases = summarizeDatabases(queries);
  if (fetchFailed) {
    const d = databases.find((x) => x.name === "PubMed");
    if (d) { d.status = "failed"; d.problem = fetchFailed; }
  }
  const reasons = new Map<string, number>();
  for (const p of papers) if (p.excluded) reasons.set(p.excluded, (reasons.get(p.excluded) ?? 0) + 1);
  return {
    ...empty, databases,
    complete: !databases.some((d) => ESSENTIAL.includes(d.name) && d.status === "failed") && !databases.some((d) => d.name === "PubMed" && tooPartial(queries)),
    coverage: {
      discovered, screened: papers.length,
      duplicates: Math.max(0, discovered - unique - fresh.length),
      over_limit: unique - ids.length - similar.length + (fresh.length - outside.length),
      relevant: wanted.length, read: picked.size + others.length,
      full_text: papers.filter((p) => p.text === "full text").length,
      left_out: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
    papers,
    trials: trials ?? [],
    pages: [
      ...(topicsAll ?? []).map((t) => ({ title: t.title, url: t.url, site: "MedlinePlus", quotes: t.summary, text: t.summary.join(" ") }))
        .filter((p) => aboutClaim(`${p.title} ${p.text}`, words)).slice(0, 2),
      ...(web ?? []).map((p) => ({ ...p, quotes: [] as string[] })),
    ],
    records: toRead,
    others: others.map((p) => ({ ...outside.find((h) => h.url === p.url)!, kind: p.kind })),
  };
}

const REVIEWS: StudyKind[] = ["Meta-analysis", "Systematic review", "Guideline"];
/** Without these two, a claim isn't rated. */
export const ESSENTIAL: Database[] = ["PubMed", "Europe PMC"];
/** The main PubMed search failed, or more than a third of them did. */
const tooPartial = (log: QueryLog[]) => {
  const pm = log.filter((q) => q.database === "PubMed");
  // The one that finds PubMed's names, and the similar papers, are extras.
  const main = pm.find((q) => q.why.startsWith("The claim's ideas"));
  return Boolean(main?.problem) || pm.filter((q) => q.problem).length * 3 > pm.length;
};

/** One line per database: how its searches went. Pure. */
export function summarizeDatabases(log: QueryLog[]): DatabaseStatus[] {
  return [...new Set(log.map((q) => q.database))].map((name) => {
    const mine = log.filter((q) => q.database === name), bad = mine.filter((q) => q.problem);
    return {
      name, searches: mine.length, found: mine.reduce((n, q) => n + (q.found ?? 0), 0),
      status: !bad.length ? "ok" : bad.length === mine.length ? "failed" : "partial",
      ...(bad.length ? { problem: bad[0].problem } : {}),
      ...(mine.some((q) => q.matched && q.found !== null && q.matched > q.found) ? { cut_off: true } : {}),
    };
  });
}
