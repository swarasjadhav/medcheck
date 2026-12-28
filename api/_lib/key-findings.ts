// "What the studies said": one sentence from each of the best-matching studies, in the study's own words.
// No AI. Code picks the sentence from the abstract's conclusion and never changes a word of it.
//
// It is not a rating. Studies are picked by kind and by how closely they match the claim, never by what
// they found, so the list can't lean one way. Only one short sentence per study leaves the server, with
// the study's name and a link next to it: whole abstracts can be copyrighted.
import { ideasNamed } from "./concepts.js";
import type { PubMedRecord } from "./pubmed.js";
import type { Evidence, StudyKind } from "./research.js";
import { mentionsAmount } from "./safety.js";

export type KeyFinding = { title: string; url: string; kind: StudyKind; journal: string; year: number | null; quote: string };

export const MAX_FINDINGS = 4;
const MIN_LENGTH = 40, MAX_LENGTH = 260;

/** Reviews first, then trials, then studies that watched people. Nothing below that is quoted: a lab or
 *  animal study's conclusion sounds like an answer about people, and isn't one. */
const RANK: Partial<Record<StudyKind, number>> = {
  "Meta-analysis": 0, "Systematic review": 0, Guideline: 0, "Randomized trial": 1, "Clinical trial": 2, "Observational study": 3,
};

/** Splits on sentence ends, not on "vs.", "e.g.", "P < .05" or "E. coli". Pure. */
export function sentencesOf(text: string): string[] {
  return text.replace(/\s+/g, " ").trim()
    .split(/(?<!\b(?:vs|e\.g|i\.e|al|approx|resp|no|Dr|St|[A-Z])\.)(?<=[.!?]["')\]]?) (?=["'(]?[A-Z0-9])/)
    .map((s) => s.trim()).filter(Boolean);
}

/** It says what was found, rather than what was done, planned or still needed. */
const FOUND = /\b(found|show(s|ed|n)?|suggest(s|ed)?|indicat(es|ed?)|support(s|ed)?|demonstrat(es|ed?)|associat(ed|ion)|link(ed)?|evidence|effects?|effective|ineffective|reduc(es?|ed|tion|ing)|increas(es?|ed|ing)|improv(es?|ed|ement|ing)|prevent(s|ed|ing)?|caus(es?|ed)|benefits?|differen(ce|ces|t)|no\b|not\b|risk|lower(s|ed)?|higher|may|appears?|likely|consistent|inconclusive|insufficient|uncertain|limited)\b/i;
const NOT_A_FINDING = /^limitations?\b|\bP[- ](for|values?)\b|[=<>≤] ?0?\.\d|\b(preliminary|pilot)\b|\blittle is known\b|\bnot (been )?(studied|assessed|examined|investigated)\b|\b[Pp]\s*[<=≤>]|\b\d+% ?CI\b|\br ?= ?-?0?\.|\b(further|future|more|additional|larger|well-designed) (\w+[ ,-]+){0,5}(research|stud(y|ies)|trials?|investigations?|work)\b|\b(is|are|remains?) (needed|warranted|required)\b|\b(we|this (study|review|paper|article|trial)) (aim(s|ed)?|sought|searched|review(s|ed)?|discuss(es|ed)?|evaluat(es|ed)|investigat(es|ed)|examin(es|ed)|assess(es|ed)|describes?)\b|\b(was|were) (searched|included|recruited|enrolled|randomi[sz]ed|assigned)\b|\bobjectives?\b|\bPROSPERO\b|\bregist(ered|ration)\b|\bfunded\b|copyright|©|all rights reserved/i;
/** Advice to a doctor or a patient. MedCheck doesn't pass on advice, even someone else's. */
const ADVICE = /\b(should|recommend(s|ed|ation|ations)?|advis(e|ed|able)|clinicians?|physicians?|must|encouraged?|counsel(l?ed|l?ing)?)\b/i;
/** "These", "they" and "such" point to a sentence the reader can't see. */
const NEEDS_CONTEXT = /^(["'(]?)(these|this|those|they|it|such|both|however|moreover|furthermore|additionally|in addition|also|thus|therefore|similarly|conversely|on the other hand|but|and)\b(?! (stud(y|ies)|review|meta-analys[ei]s|systematic|trials?|results?|findings?|data|analys[ei]s|evidence|cohort|umbrella|network|updated|large|randomi[sz]ed))/i;

/** The sentence that best says what a study found about the claim, word for word, or null. Pure. */
export function keySentence(r: Pick<PubMedRecord, "abstract" | "sections">, ideas: string[][]): string | null {
  const conclusion = r.sections?.filter((s) => /CONCLUSION|INTERPRETATION|IMPLICATION/.test(s.label)).map((s) => s.text).join(" ");
  const all = sentencesOf(conclusion || r.abstract);
  // With no labeled conclusion, what a study found is at the end.
  const pool = conclusion ? all : all.slice(-4);
  let best: { text: string; score: number } | null = null;
  pool.forEach((raw, i) => {
    const text = raw.replace(/^(authors['’] )?(conclusions?|interpretation|findings|results|significance|in conclusion|in summary)\s*(\([^)]*\))?\s*[:.]\s*/i, "").trim();
    if (text.length < MIN_LENGTH || text.length > MAX_LENGTH || !/[.!?]["')\]]?$/.test(text)) return;
    // An amount someone could copy, or advice, is never quoted.
    if (!FOUND.test(text) || NOT_A_FINDING.test(text) || ADVICE.test(text) || mentionsAmount(text)) return;
    // It has to be about this claim: the thing itself and what it's said to do. One detail of a longer
    // claim may be missing ("stains" when it's about coffee and teeth).
    const named = ideasNamed(text, ideas);
    if (!named.includes(0) || named.length < Math.max(2, ideas.length - 1)) return;
    const score = named.length * 10 - (NEEDS_CONTEXT.test(text) ? 6 : 0) + (conclusion ? -i : i) * 0.5;
    if (!best || score > best.score) best = { text, score };
  });
  return (best as { text: string } | null)?.text ?? null;
}

/** "Is it safe?", and anything about babies or pregnancy. One sentence saying "it was safe", from a study of
 *  other people, could be taken as a yes, so these get the counts and the links but no quotes. */
const TOO_RISKY = /\b(safe|safely|safety|unsafe|danger(ous)?|toxic|side effects?|overdose|pregnan\w*|breast ?feeding|bab(y|ies)|infants?|newborns?)\b/i;

/** One sentence from each of the best studies that test the claim. Pure. */
export function keyFindings(e: Pick<Evidence, "claim" | "papers" | "records" | "ideas" | "complete">, max = MAX_FINDINGS): KeyFinding[] {
  // Part of the studies could look like all of them.
  if (!e.complete || TOO_RISKY.test(e.claim)) return [];
  const enough = Math.max(2, e.ideas.length - 1);
  const byId = new Map(e.records.map((r) => [r.pmid, r]));
  return e.papers.flatMap((p) => {
    const r = p.pmid ? byId.get(p.pmid) : undefined, rank = RANK[p.kind];
    if (!r || rank === undefined || !p.read || p.role !== "direct" || p.notice?.kind === "retracted" || p.notice?.kind === "concern") return [];
    // Its title is about the claim too, so a study of something else that mentions it in passing stays out.
    if (ideasNamed(p.title, e.ideas).length < enough) return [];
    const quote = keySentence(r, e.ideas);
    if (!quote) return [];
    // A sentence that names everything in the claim answers it better than one that names half.
    const whole = ideasNamed(quote, e.ideas).length === e.ideas.length;
    return [{ rank: rank + (whole ? 0 : 2), relevance: p.relevance, f: { title: p.title, url: p.url, kind: p.kind, journal: p.journal, year: p.year, quote } }];
  }).sort((a, b) => a.rank - b.rank || b.relevance - a.relevance).slice(0, max).map((x) => x.f);
}
