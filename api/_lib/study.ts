// The facts "Explain this study" is built from, read by code out of a paper's own PubMed record. No AI:
// nothing here is written for the paper, so nothing can be made up. A fact the record doesn't have is
// left out. Abstracts can be copyrighted, so the app only ever gets a sentence or two, as a quote.
import { isRetracted, pubmedUrl, studyTypeFromPubMed, type PubMedRecord } from "./pubmed.js";

export type StudyCard = {
  pmid: string; title: string; journal: string; url: string;
  authors: string[]; more_authors: number;
  /** "2018 Feb", as PubMed gives it. */
  published: string | null; year: number | null;
  type: string | null;
  doi: string | null; full_text_url: string | null;
  /** How the summary puts its size: "1,011 individuals", "31 studies". */
  people: string | null; studies: string | null;
  /** Short quotes from the paper's own summary. */
  conclusion: string | null; results: string | null; limits: string | null; plain: string | null;
  registered: string | null;
  notice: string | null;
  has_abstract: boolean;
};

const AUTHORS_SHOWN = 6;
const QUOTE_MAX = 340;
const REVIEWS = ["Meta-analysis", "Systematic review", "Guideline", "Review"];

/** Splits text into sentences without breaking on "vs." or "e.g.". */
export function sentences(text: string): string[] {
  return text.replace(/\b(vs|e\.g|i\.e|et al|approx|cf|fig|no|dr|st|ca)\.\s/gi, (m) => m.replace(/\s$/, "\u0001"))
    .replace(/([a-z)\]]\.)(?=[A-Z][a-z])/g, "$1 ").split(/(?<=[.!?]["')\]]?)\s+(?=[A-Z0-9"'(])/).map((s) => s.replaceAll("\u0001", " ").trim()).filter(Boolean);
}

/** The first whole sentences that fit. A single sentence too long to quote gives nothing, never half of one. */
function quote(list: string[], max = QUOTE_MAX, most = 2): string | null {
  const out: string[] = [];
  for (const s of list) {
    if (out.length >= most || [...out, s].join(" ").length > max) break;
    out.push(s);
  }
  return out.length ? out.join(" ") : null;
}

const section = (r: PubMedRecord, label: RegExp) => (r.sections ?? []).filter((s) => label.test(s.label)).map((s) => s.text).join(" ");

const CONCLUDES = /^(in conclusion|in summary|to conclude|conclusions?:|overall|taken together|we conclude|we found|our (results|findings|data|analysis|study)|these (results|findings|data)|the (results|findings|present|current|evidence)|this (study|review|meta-analysis|trial))/i;
export function conclusionOf(r: PubMedRecord): string | null {
  const own = section(r, /CONCLUSION|INTERPRETATION/).replace(/\b(clinical |review |trial |systematic review |study )?(trial )?registration\b[^.]*\d.*$/i, "").trim();
  if (own) return quote(sentences(own));
  // With no part labeled "conclusions", they are at the end. Never guess from an abstract cut short.
  const all = sentences(r.abstract);
  if (all.length < 3 || /truncated at \d+ words/i.test(r.abstract)) return null;
  const tail = all.slice(-3).filter((s) => !/copyright|©|registration|prospero|funded|supported by/i.test(s));
  const from = tail.findIndex((s) => CONCLUDES.test(s));
  return from < 0 ? null : quote(tail.slice(from).map((s) => s.replace(/^conclusions?:\s*/i, "")));
}

const NUMBERS = /\d+(\.\d+)?\s?%|\bCI\b|\bp\s?[<=>]|\bRR\b|\bOR\b|\bHR\b|\bSMD\b|\bMD\b/;
export function resultsOf(r: PubMedRecord): string | null {
  const list = sentences(section(r, /RESULT|FINDING/));
  const fit = list.filter((s) => NUMBERS.test(s) && !/\bbaseline\b/i.test(s) && s.length <= QUOTE_MAX);
  return fit[0] ?? null;
}

const LIMITS = /\b(limitations?|limited by|small sample|sample sizes? (was|were) small|(considerable|substantial|significant|high|large) heterogeneity|(high|unclear|serious) risk of bias|(very )?low[- ](quality|certainty) (of (the )?)?(evidence|studies|trials)|(evidence|quality|certainty) (is|was) (very )?low|interpret\w*[^.]{0,40}(caution|cautiously)|(further|more|larger|future) [a-z -]{0,40}(is|are) (needed|required|warranted|necessary)|insufficient evidence|(does|do) not establish caus)/i;
// Sentences about how a review was done ("risk of bias was assessed with...") aren't limits of its findings.
const METHOD = /\b(was|were) (assessed|evaluated|appraised|examined|performed|conducted|searched|calculated|used)\b|\bto (assess|evaluate|examine|determine|investigate)\b/i;
/** One sentence where the authors name a weakness, from their results or conclusions, or null. */
export function limitsOf(r: PubMedRecord): string | null {
  const text = r.sections ? section(r, /RESULT|FINDING|CONCLUSION|INTERPRETATION|LIMITATION|DISCUSSION/) : sentences(r.abstract).slice(2).join(" ");
  return sentences(text).find((s) => s.length <= QUOTE_MAX && LIMITS.test(s) && !METHOD.test(s)) ?? null;
}

const NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d{2,7})`;
const WHO = String.raw`(?:participants|adults|patients|people|persons|children|adolescents|teenagers|students|women|men|individuals|subjects|volunteers|infants|athletes|boys|girls|males|females|respondents|twins|players|employees|workers)`;
const LEAD = String.raw`(?:total of|included|including|enrolled|recruited|randomi[sz]ed|assigned|involving|comprising|studied|surveyed|followed|among|with|from|n\s?=)\s+(?:[a-z]+\s+)?`;
const value = (m: string) => Number(m.replaceAll(",", ""));
/** The largest count that comes with a word like "included", or null. A year is never a count. */
function counted(raw: string, noun: string): string | null {
  // "47 471 adults" is one number, written the European way.
  const text = raw.replace(/\b(\d{1,3})[\s\u2009\u202f\u00a0·](\d{3})\b(?=\s+[a-z])/g, "$1,$2");
  let best: { n: number; words: string } | null = null;
  for (const m of text.matchAll(new RegExp(`(?:${LEAD}|(?:^|[.:;]\\s+))(${NUM}\\s+(?:[a-z-]+\\s+){0,2}?${noun})\\b`, "gi"))) {
    const n = value(m[2]);
    if ((n >= 1900 && n <= 2099 && !m[2].includes(",")) || /\b(years?|months?|weeks?|days?|hours?|minutes?|mg|of|and|or|in|to|per|than)\b/i.test(m[1])) continue;
    if (!best || n > best.n) best = { n, words: m[1].replace(/\s+/g, " ") };
  }
  return best?.words.replace(/^\d{5,}/, (d) => Number(d).toLocaleString("en-US")) ?? null;
}
export const peopleOf = (r: PubMedRecord) => counted(r.abstract, WHO);
export const studiesOf = (r: PubMedRecord) => counted(r.abstract, String.raw`(?:studies|trials|RCTs|articles|reviews|publications|cohorts)`);

/** What kind of study it is: PubMed's label, or what the paper calls itself in its own title when
 *  PubMed has no label or only says "Review". */
export function typeOf(r: Pick<PubMedRecord, "publicationTypes" | "title">): string | null {
  const type = studyTypeFromPubMed(r.publicationTypes);
  if ((type && type !== "Review") || /\bprotocol\b/i.test(r.title)) return type;
  if (/\bmeta-?\s?analy(sis|ses|tic)\b/i.test(r.title)) return "Meta-analysis";
  if (/\b(systematic|umbrella) (literature )?review\b/i.test(r.title)) return "Systematic review";
  if (type) return type;
  if (/\brandomi[sz]ed\b.*\btrial\b/i.test(r.title)) return "Randomized trial";
  if (/\b(cohort|cross-sectional|case-control|observational|longitudinal|prospective) (study|analysis|survey)\b/i.test(r.title)) return "Observational study";
  return null;
}

export function studyCard(r: PubMedRecord): StudyCard {
  const type = typeOf(r);
  const authors = r.authors ?? [];
  const reg = r.registered ?? [];
  return {
    pmid: r.pmid, title: r.title, journal: r.journal, url: pubmedUrl(r.pmid),
    authors: authors.slice(0, AUTHORS_SHOWN), more_authors: Math.max(0, authors.length - AUTHORS_SHOWN),
    published: r.published ?? null, year: r.year, type,
    doi: r.doi ?? null, full_text_url: r.pmcid ? `https://pmc.ncbi.nlm.nih.gov/articles/${r.pmcid}/` : null,
    people: peopleOf(r), studies: type && REVIEWS.includes(type) ? studiesOf(r) : null,
    conclusion: conclusionOf(r), results: resultsOf(r), limits: limitsOf(r),
    // The findings are at the end of these, after the background.
    plain: r.plainSummary ? quote(sentences(r.plainSummary).slice(-2), 420) : null,
    registered: reg[0] ?? null,
    notice: isRetracted(r) ? "retracted" : r.notice?.kind ?? null,
    has_abstract: Boolean(r.abstract),
  };
}
