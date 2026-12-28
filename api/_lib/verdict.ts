// The verdict and the confidence, worked out by code from both readers' notes.
//
//   Verdict     what the evidence says. It follows the tested rating in rubric.ts (strong, limited,
//               unclear, contradicts), which the accuracy test measures, and adds two finer steps.
//   Confidence  how sure we can be. It starts from the best kind of study behind the verdict and goes
//               down one step for each problem found. The problems are the ones the GRADE approach asks
//               about (risk of bias, inconsistency, indirectness, imprecision), but this is a simple set
//               of rules made by a student team. It is not a GRADE assessment, and the app never says so.
//
// Never a percentage: the inputs aren't numbers that could make one honest.
import { combineNotes, isLinkClaim, settle, weight, type Rating, type StudyNote } from "./rubric.js";
import type { Evidence } from "./research.js";

export type Verdict = "supported" | "mostly_supported" | "mixed" | "mostly_contradicted" | "contradicted" | "insufficient";
export type Confidence = "high" | "moderate" | "low" | "very_low";

export type StudyFinding = { pmid: string; finding: "supports" | "against" | "mixed" | "unclear"; counted: boolean; conflicting: boolean; narrower_group: boolean };
export type Assessment = {
  /** The tested rating this goes with. If a person changes the rating, this no longer applies. */
  rating: Rating;
  verdict: Verdict;
  confidence: Confidence;
  /** Why this verdict, in plain sentences. Fixed wording with counts from the notes: no AI writes it. */
  why: string[];
  /** What kept the confidence from being higher. */
  lowered: string[];
  /** What research could change the conclusion. */
  could_change: string[];
  counts: { counted: number; supports: number; against: number; mixed: number; unclear: number; reviews: number; trials: number; websites: number; background: number };
  studies: StudyFinding[];
  evaluated_at: string;
};

const LEVELS: Confidence[] = ["very_low", "low", "moderate", "high"];
/** Change these numbers to change how strict the confidence is. The tests describe each one. */
export const CONFIDENCE_RULES = {
  /** Lower when studies pointing the other way carry at least this share of the weight. */
  conflictShare: 0.25,
  /** Lower when the readers disagreed on more than this share of the studies. */
  disagreeShare: 0.34,
  /** Lower when no review pools the studies and fewer people than this were studied in all. */
  fewPeople: 400,
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const findingOf = (s: StudyNote): StudyFinding["finding"] =>
  s.direction === "supports" ? "supports" : s.direction === "contradicts" || s.direction === "no_effect" ? "against" : s.direction === "mixed" ? "mixed" : "unclear";

/** Pure. `references`: the PMIDs each counted review lists, so a trial inside a review isn't counted
 *  as a second, independent result. `registered`: each paper's trial register numbers, so several
 *  papers from one trial count once. `gaps`: databases that didn't answer fully. */
export function assess(input: {
  rating: Rating; first: StudyNote[]; second: StudyNote[]; claim: string;
  references?: Map<string, string[]>; registered?: Map<string, string[]>; gaps?: string[]; now?: Date;
}): Assessment {
  const { rating, claim } = input;
  const linkClaim = isLinkClaim(claim);
  const notes = combineNotes(input.first, input.second).map(settle);
  const about = notes.filter((s) => s.relevant);
  const isReview = (s: StudyNote) => s.design === "systematic_review_meta_analysis" || s.design === "guideline";
  const countable = about.filter((s) => s.humans && weight(s) > 0);
  // Papers from one trial (the same register number): the strongest and largest speaks for it.
  const seen = new Set<string>(), repeats = new Set<string>();
  for (const s of [...countable].filter((x) => !isReview(x)).sort((a, b) => weight(b) - weight(a) || (b.sample_size ?? 0) - (a.sample_size ?? 0))) {
    const ids = input.registered?.get(s.pmid) ?? [];
    if (ids.some((id) => seen.has(id))) repeats.add(s.pmid);
    ids.forEach((id) => seen.add(id));
  }
  const used = countable.filter((s) => !repeats.has(s.pmid));
  const w = (f: StudyFinding["finding"]) => used.filter((s) => findingOf(s) === f).reduce((n, s) => n + weight(s), 0);
  const support = w("supports"), against = w("against"), mixed = w("mixed"), total = support + against + mixed;

  let verdict: Verdict;
  if (rating === "strong") verdict = "supported";
  else if (rating === "limited") verdict = "mostly_supported";
  else if (rating === "contradicts") verdict = support + mixed > 0 ? "mostly_contradicted" : "contradicted";
  // Unclear covers two different answers: studies that disagree, and too few studies.
  else verdict = total >= 3 && (mixed > 0 || (support > 0 && against > 0)) && used.length >= 2 ? "mixed" : "insufficient";
  // One small opposing study among many doesn't make a plain result "mostly".
  if (verdict === "mostly_contradicted" && support + mixed / 2 < 0.1 * total) verdict = "contradicted";

  const side = verdict === "supported" || verdict === "mostly_supported" ? "supports" : verdict === "contradicted" || verdict === "mostly_contradicted" ? "against" : null;
  const backing = side ? used.filter((s) => findingOf(s) === side) : used;
  // A trial that a counted review already pools isn't a second result.
  const pooled = new Set(backing.filter(isReview).flatMap((s) => input.references?.get(s.pmid) ?? []));
  const independent = backing.filter((s) => !pooled.has(s.pmid));

  const lowered: string[] = [], could: string[] = [];
  const best = Math.max(0, ...backing.map(weight));
  let level = best >= 3 ? 3 : best >= 2 ? 2 : best > 0 ? 1 : 0;
  const down = (why: string, change?: string) => { level--; lowered.push(why); if (change) could.push(change); };
  if (level === 2) could.push("Larger trials, or a review that pools the trials");
  if (level === 1) { lowered.push("Only studies that watched people, not trials, back this up."); could.push("Controlled trials that test the claim directly"); }

  // Risk of bias: a link can't show cause. Finding no link does speak against a cause.
  if (side === "supports" && !linkClaim && backing.length && backing.every((s) => s.link_only) && level > 1) {
    down("The studies only watched people and found a link, which can't show that one thing causes the other.", "Trials that change the thing being tested, instead of only watching people");
  }
  const other = side === "supports" ? against + mixed / 2 : side === "against" ? support + mixed / 2 : 0;
  if (side && total > 0 && other / total >= CONFIDENCE_RULES.conflictShare) down("Some studies that tested the claim point the other way.", "New large studies that explain why the results differ");
  if (backing.length && backing.every((s) => s.narrower_group || s.small_effect) && backing.some((s) => s.narrower_group)) {
    down("The studies looked only at certain groups of people, not people in general.", "Studies in people in general");
  }
  const people = backing.reduce((n, s) => n + (s.sample_size ?? 0), 0);
  if (backing.length && !backing.some(isReview) && people > 0 && people < CONFIDENCE_RULES.fewPeople) {
    down(`The studies were small: about ${people} people in all.`, "Studies with more people");
  }
  if (independent.length === 1 && used.length > 0) {
    down(backing.length > 1 ? "The other studies found are already counted inside one review, so this rests on one independent result." : "This rests on a single result that nothing else found here repeats.", "Another team repeating the result");
  }
  const both = input.first.flatMap((a) => { const b = input.second.find((x) => x.pmid === a.pmid); return b && (a.relevant || b.relevant) ? [[a, b] as const] : []; });
  const split = both.filter(([a, b]) => findingOf(a) !== findingOf(b)).length;
  if (both.length >= 3 && split / both.length > CONFIDENCE_RULES.disagreeShare) down("The two AI readers read several of the studies differently, so a person should look at them.");
  const gaps = input.gaps ?? [];
  if (gaps.length) {
    lowered.push(`${list(gaps)} didn't answer fully when we searched, so a study may be missing.`);
    level = Math.min(level, 2);
  }
  if (verdict === "mixed") { level = Math.min(level, 1); lowered.push("Studies that tested the claim disagree."); could.push("Large trials or a review that settle why the studies disagree"); }
  if (verdict === "mostly_supported" || verdict === "mostly_contradicted") level = Math.min(level, 2);
  if (verdict === "insufficient") { level = 0; could.push("Good studies in people that test this exact claim"); }

  const count = (f: StudyFinding["finding"]) => used.filter((s) => findingOf(s) === f).length;
  const reviews = used.filter(isReview).length, trials = used.filter((s) => s.design === "rct").length, websites = used.filter((s) => s.design === "health_site").length;
  const uncounted = about.length - used.length;
  const lab = about.filter((s) => !s.humans || s.design === "animal_or_lab").length;
  const why: string[] = [];
  if (used.length) {
    const kinds = [reviews && plural(reviews, "review or guideline", "reviews or guidelines"), trials && plural(trials, "controlled trial"),
      used.length - reviews - trials - websites && plural(used.length - reviews - trials - websites, "study that watched people", "studies that watched people"),
      websites && plural(websites, "health organization page")].filter(Boolean) as string[];
    why.push(`We counted ${plural(used.length, "source")} that tested this claim in people: ${list(kinds)}.`);
    const told = ([["supports", "found what the claim says"], ["against", "found no effect or the opposite"], ["mixed", "had mixed results"], ["unclear", "didn't give a clear answer"]] as const)
      .filter(([f]) => count(f) > 0).map(([f, words]) => `${count(f)} ${words}`);
    why.push(`${list(told)}.`);
  } else why.push("We found no studies in people that tested this claim well enough to count.");
  if (lab) why.push(`${plural(lab, "lab or animal study", "lab or animal studies")} looked at it too. ${lab === 1 ? "It" : "They"} can suggest how something works, but not whether it happens in people's lives, so ${lab === 1 ? "it doesn't" : "they don't"} count toward the verdict.`);
  else if (uncounted > repeats.size) why.push(`${plural(uncounted - repeats.size, "more paper")} about it didn't count toward the verdict, because case reports and opinion reviews can't test a claim.`);
  if (repeats.size) why.push(`${plural(repeats.size, "paper")} ${repeats.size === 1 ? "reports" : "report"} a trial we already counted, so ${repeats.size === 1 ? "it wasn't" : "they weren't"} counted again.`);
  if (pooled.size && backing.some((s) => pooled.has(s.pmid))) why.push("Studies already pooled inside a review we counted weren't treated as extra proof.");

  const minority = (s: StudyNote) => { const f = findingOf(s); return side === "supports" ? f === "against" : side === "against" ? f === "supports" : false; };
  return {
    rating, verdict, confidence: LEVELS[Math.max(0, Math.min(3, level))], why, lowered: [...new Set(lowered)],
    could_change: [...new Set([...could, "A correction or retraction of a study used here"])].slice(0, 4),
    counts: { counted: used.length, supports: count("supports"), against: count("against"), mixed: count("mixed"), unclear: count("unclear"), reviews, trials, websites, background: uncounted },
    studies: about.filter((s) => /^\d+$/.test(s.pmid)).map((s) => ({ pmid: s.pmid, finding: findingOf(s), counted: used.includes(s), conflicting: used.includes(s) && minority(s), narrower_group: Boolean(s.narrower_group) })),
    evaluated_at: (input.now ?? new Date()).toISOString(),
  };
}

/** Databases that were searched but didn't answer every search. */
export const gapsIn = (e: Pick<Evidence, "databases">) => e.databases.filter((d) => d.status !== "ok" && !["MedlinePlus", "OpenAlex", "Trusted health websites"].includes(d.name)).map((d) => d.name);
