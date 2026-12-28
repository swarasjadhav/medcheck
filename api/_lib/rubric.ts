// The rating rubric. Code, not AI, picks the rating from the AI's study notes.
// These weights and cutoffs are a STARTING POINT for the team to agree on.
// Once agreed, publish them on the "How we rate" page so anyone can check a rating.

import { LINK_CLAIM } from "../../src/lib/rating-check.js";

export type Design =
  | "systematic_review_meta_analysis" | "guideline" | "rct" | "cohort" | "case_control"
  | "cross_sectional" | "case_report" | "animal_or_lab" | "narrative_review" | "other"
  | "health_site"; // a page from a site on the allow-list in sites.ts (CDC, NHS, Mayo Clinic, ...)
export type Direction = "supports" | "contradicts" | "no_effect" | "mixed" | "unclear";
export type StudyNote = {
  pmid: string;          // a PubMed ID, or a website source's id ("S1") when design is health_site
  design: Design;
  humans: boolean;
  sample_size: number | null;
  direction: Direction;
  relevant: boolean;
  /** The study found only a small effect, or an effect only in some groups of people. */
  small_effect?: boolean;
  /** The study only watched people and found a link (or is a review of only such studies). It can
   *  show that two things go together, not that one causes the other. Trials and reviews of trials: false. */
  link_only?: boolean;
  /** The study looked only at a narrower group of people than the claim is about (only people with
   *  a particular disease or condition, only athletes, only one age group). */
  narrower_group?: boolean;
};
export type Rating = "strong" | "limited" | "unclear" | "contradicts";

const HIGH_QUALITY: Design[] = ["systematic_review_meta_analysis", "guideline"];

export function weight(s: StudyNote): number {
  switch (s.design) {
    case "systematic_review_meta_analysis":
    case "guideline":
      return 4;
    case "rct":
      return (s.sample_size ?? 0) >= 100 ? 3 : 2;
    case "cohort":
    case "case_control":
      return 1;
    case "cross_sectional":
      return 0.5;
    case "health_site":
      // A health organization's page summarizes evidence but isn't a study. It counts like a
      // small trial, and never on its own toward "Strong" (that needs a review or guideline).
      return 2;
    default:
      return 0; // case reports, lab or animal studies, narrative reviews, opinion pieces
  }
}

// The ratings follow the definitions on the "How we rate evidence" page (LEVEL_DEFINITIONS):
//   Strong: a systematic review of randomized trials, or several large trials, found consistent
//     results that support the claim.
//   Limited: some good evidence, but the effect is small, applies only to some people, or comes
//     mostly from observational studies.
//   Unclear: few studies, results that conflict, or low-quality studies.
//   Contradicts: good-quality studies show the claim is false.
// "Good" studies here are reviews, guidelines and trials of 100 people or more.
// Strong and Contradicts mirror each other: each needs good studies with a clear result (not a
// small effect or one only in some people), and the good studies have to agree.
const isGood = (s: StudyNote) => HIGH_QUALITY.includes(s.design) || (s.design === "rct" && (s.sample_size ?? 0) >= 100);
const isAgainst = (s: StudyNote) => s.direction === "contradicts" || s.direction === "no_effect";

/** One study's note as a line of the rating trace. Notes that weren't counted say why. */
export function noteLine(s: StudyNote): string {
  const skipped = !s.relevant ? ", not about this claim" : !s.humans ? ", not in people" : weight(s) === 0 ? ", design not counted" : "";
  return `${s.design === "health_site" ? "Website" : "PMID"} ${s.pmid}: ${s.design.replaceAll("_", " ")}, weight ${weight(s)}, ` +
    `${s.direction.replace("_", " ")}${s.small_effect ? ", small effect or only some people" : ""}${s.link_only ? ", link only (observational)" : ""}${skipped}`;
}

/** A claim that only says two things are linked ("linked to", "associated with"), not that one causes
 *  the other. Studies that only found a link can support it. Every other claim is about cause. */
export const isLinkClaim = (claim: string) => LINK_CLAIM.test(claim);

/** What code fixes in a note before rating: a benefit found only in a narrower group of people than
 *  the claim is about doesn't show the claim for everyone, so it counts as mixed (an effect only in
 *  some people). A trial isn't a study that only found a link. */
export function settle(s: StudyNote): StudyNote {
  let n = { ...s };
  if (n.narrower_group && n.direction === "supports") n = { ...n, direction: "mixed", small_effect: true };
  if (n.design === "rct") n = { ...n, link_only: false };
  return n;
}

export function rate(input: StudyNote[], opts: { linkClaim?: boolean } = {}): { rating: Rating; trace: string[] } {
  const notes = input.map(settle);
  const used = notes.filter((s) => s.relevant && s.humans && weight(s) > 0);
  // A study that only found a link can't show that one thing causes another. For a claim about cause
  // it never counts as support on its own; it can only add to support that trials or reviews of
  // trials already give ("Limited: ... comes mostly from observational studies"). Finding no link
  // still counts against, since a cause would show up as a link.
  const linkOnlyFor = (s: StudyNote) => !opts.linkClaim && Boolean(s.link_only) && (s.direction === "supports" || s.direction === "mixed");
  // Some good evidence for the claim: a review, guideline or large trial that supports it (for a claim
  // about cause, not one that only found a link), or two or more health organizations that do. This
  // mirrors two or more health organizations saying the claim is wrong counting as good evidence against.
  const trialFor = used.some((s) => isGood(s) && s.direction === "supports" && (opts.linkClaim || !s.link_only)) ||
    used.filter((s) => s.design === "health_site" && s.direction === "supports").length >= 2;
  const trace: string[] = [];
  let support = 0, against = 0, total = 0;
  let strongAgainst = false;
  let sitesAgainst = 0;

  for (const s of used) {
    const w = weight(s);
    total += w;
    const countFor = !linkOnlyFor(s) || trialFor;
    if (s.direction === "supports" && countFor) support += w;
    if (isAgainst(s)) {
      against += w;
      // Only a clear result counts as strong evidence that the claim is false. A good study that found
      // no effect in just some groups, or only a small difference, doesn't show the claim is false.
      if (w >= 3 && !s.small_effect) strongAgainst = true;
      if (s.design === "health_site") sitesAgainst++;
    }
    if (s.direction === "mixed") {
      if (countFor) support += w / 2;
      against += w / 2;
    }
    trace.push(noteLine(s) + (countFor ? "" : ", a link alone isn't counted as support"));
  }
  // Studies about the claim that weren't counted (case reports, narrative reviews, lab studies) are
  // listed too, so the team can see what was found.
  const uncounted = notes.filter((s) => s.relevant && s.humans && weight(s) === 0);
  for (const s of uncounted) trace.push(noteLine(s));
  // Two or more health organizations saying the claim is wrong counts as good evidence against.
  if (sitesAgainst >= 2) strongAgainst = true;

  // Strong needs a review or guideline, or three or more large trials ("several"), that support the claim with more than
  // a small effect, and the good studies have to agree: at least 3 of every 4 good studies that
  // found a direction support the claim.
  // Good studies that support the claim. For a claim about cause, a study that only found a link
  // doesn't count here: it can't show cause, so it neither backs Strong nor makes the good studies disagree.
  const goodFor = used.filter((s) => isGood(s) && s.direction === "supports" && (opts.linkClaim || !s.link_only));
  const goodAgainst = used.filter((s) => isGood(s) && isAgainst(s));
  // Studies that only found a link can't show cause ("Limited: comes mostly from observational
  // studies"), so they never count as the key support for Strong.
  const clearFor = goodFor.filter((s) => !s.small_effect);
  const keySupport = clearFor.some((s) => HIGH_QUALITY.includes(s.design)) || clearFor.filter((s) => s.design === "rct").length >= 3;
  const consistent = goodFor.length >= 3 * goodAgainst.length;
  const mostlySmall = goodFor.length > 0 && goodFor.filter((s) => !s.small_effect).length * 2 < goodFor.length;
  const linkSupport = used.filter((s) => linkOnlyFor(s) && s.direction === "supports").reduce((a, s) => a + weight(s), 0);
  // Strong is "a review of trials, or several large trials, with consistent results", so for a claim
  // about cause only support that isn't a link alone counts toward it. Links can still add to Limited.
  const linkMixed = used.filter((s) => linkOnlyFor(s) && s.direction === "mixed").reduce((a, s) => a + weight(s) / 2, 0);
  const causalSupport = trialFor ? support - linkSupport - linkMixed : support;
  const mostlyLinks = trialFor && linkSupport * 2 > support;
  // For Contradicts, a review or guideline that found a real effect in some people means the pooled
  // evidence itself says the claim holds for some people, so it isn't plainly false. (One trial
  // finding that isn't enough to outweigh reviews and guidelines.)
  const goodSomeFor = used.filter((s) => HIGH_QUALITY.includes(s.design) && s.direction === "mixed" && s.small_effect);
  trace.push(`Support ${support}, against ${against}, total ${total}; good studies: ${goodFor.length} for, ${goodAgainst.length} against`);

  // "Unclear: few studies." One trial or one observational study, however large, is a single result
  // that nothing has repeated. A review or guideline already pools many studies, so it can stand alone.
  const singleStudy = used.length === 1 && !HIGH_QUALITY.includes(used[0].design);
  if (total < 3 || singleStudy) {
    const why = used.length === 0 && uncounted.length > 0
      ? "Only studies whose design isn't counted (like case reports or narrative reviews) were found, so: Unclear"
      : singleStudy && total >= 3 ? "Only one study counted, and one result alone isn't settled, so: Unclear"
      : "Too little good evidence, so: Unclear";
    return { rating: "unclear", trace: [...trace, why] };
  }
  // One good study against the claim, with nothing else counted against it, doesn't settle it when
  // two or more good studies looked at the same claim and couldn't tell.
  const loneAgainst = used.filter(isAgainst).length === 1 &&
    used.filter((s) => isGood(s) && s.direction === "unclear").length >= 2;
  // Contradicts mirrors Strong: the good studies have to agree, at least 3 of every 4 good studies
  // that found a direction going against the claim.
  if (!loneAgainst && against >= 2 * support && strongAgainst && goodAgainst.length >= 3 * (goodFor.length + goodSomeFor.length)) {
    return { rating: "contradicts", trace: [...trace, "Good evidence against, so: Contradicts"] };
  }
  if (keySupport && consistent && !mostlySmall && causalSupport >= 6 && causalSupport >= 2 * against) {
    return { rating: "strong", trace: [...trace, "Good studies, including a review, guideline or several large trials, consistently support it, so: Strong"] };
  }
  // Limited needs some good evidence for the claim: a review, guideline or large trial that supports
  // it. Support from small trials alone is low-quality evidence, which is Unclear.
  if (support > against && trialFor) {
    const why = mostlySmall ? "the good studies mostly found a small effect or one only in some people"
      : mostlyLinks ? "the support comes mostly from studies that only found a link, which can't show cause"
      : !keySupport ? "there's no supporting review, guideline or set of several large trials"
      : "the good studies don't agree consistently enough";
    return { rating: "limited", trace: [...trace, `More support than not, but ${why}, so: Limited`] };
  }
  // The Limited definition: "some good evidence, but the effect is small or applies only to some
  // people". Two or more good studies finding just that, with none finding a clear effect, is
  // that pattern, even when other studies found no effect overall.
  const smallGood = used.filter((s) => isGood(s) && s.small_effect && !linkOnlyFor(s) && (s.direction === "supports" || s.direction === "mixed"));
  if (smallGood.length >= 2 && clearFor.length === 0) {
    return { rating: "limited", trace: [...trace, `${smallGood.length} good studies found an effect that is small or only in some people, so: Limited`] };
  }
  if (support > against) {
    return { rating: "unclear", trace: [...trace, "More support than not, but no review, guideline or large trial supports it, so: Unclear"] };
  }
  if (used.some((s) => linkOnlyFor(s) && s.direction === "supports") && !trialFor) {
    return { rating: "unclear", trace: [...trace, "The studies for it only found a link, which can't show cause, so: Unclear"] };
  }
  if (loneAgainst && strongAgainst) {
    return { rating: "unclear", trace: [...trace, "Only one study goes against it, and other good studies couldn't tell, so: Unclear"] };
  }
  return { rating: "unclear", trace: [...trace, "Evidence is mixed, so: Unclear"] };
}

/** Whether there is enough here to be worth a reader's time. Any rating but Unclear is. An Unclear one
 *  is only when good studies really tested the claim and came out differently: at least two counted
 *  studies found a direction, one of them a review, guideline or trial of 100 or more. Otherwise
 *  Unclear only means the search found little, and the nightly job skips the claim. */
export function enoughToRate(notes: StudyNote[], rating: Rating): boolean {
  if (rating !== "unclear") return true;
  const tested = notes.map(settle).filter((s) => s.relevant && s.humans && weight(s) > 0 && s.direction !== "unclear");
  return tested.length >= 2 && tested.some(isGood);
}

// Lower design weight first; among equal weights, the plainer design.
const DESIGN_ORDER: Design[] = ["case_report", "animal_or_lab", "narrative_review", "other", "cross_sectional",
  "case_control", "cohort", "health_site", "rct", "guideline", "systematic_review_meta_analysis"];
const lowerDesign = (a: StudyNote, b: StudyNote): Design =>
  weight(a) !== weight(b) ? (weight(a) < weight(b) ? a.design : b.design)
    : DESIGN_ORDER.indexOf(a.design) <= DESIGN_ORDER.indexOf(b.design) ? a.design : b.design;

/** Where the two readers disagree on a study's direction, what code counts. */
function agreedDirection(a: Direction, b: Direction): Direction {
  if (a === b) return a;
  const against = (d: Direction) => d === "no_effect" || d === "contradicts";
  const has = (d: Direction) => a === d || b === d;
  if (has("supports") && has("mixed")) return "mixed";            // both found some support
  if (against(a) && against(b)) return "no_effect";               // both found it doesn't hold
  if (has("mixed") && (against(a) || against(b))) return "mixed"; // both found it doesn't fully hold
  return "unclear";                                               // a real disagreement: not counted either way
}

/** Two independent readers (two different AI models) each note every study. A study counts only as
 *  far as both agree, the way systematic reviews have two people take notes on each study
 *  independently. Whether a study is about the claim works like screening in those reviews: it is
 *  looked at if either reader says it is about the claim. (Requiring both made the count of studies
 *  swing from run to run, which made ratings less steady.) For everything else code takes the more
 *  careful reading: the lower design weight and the smaller sample size, a small effect, a narrower
 *  group or link only if either says so, and a direction only as far as both found it. A study only
 *  one reader noted isn't counted. */
export function combineNotes(first: StudyNote[], second: StudyNote[]): StudyNote[] {
  const out: StudyNote[] = [];
  for (const a of first) {
    if (out.some((x) => x.pmid === a.pmid)) continue;
    const b = second.find((x) => x.pmid === a.pmid);
    if (!b) continue;
    const sizes = [a.sample_size, b.sample_size].filter((n): n is number => typeof n === "number");
    out.push({
      pmid: a.pmid,
      design: lowerDesign(a, b),
      humans: a.humans && b.humans,
      sample_size: sizes.length ? Math.min(...sizes) : null,
      direction: agreedDirection(a.direction, b.direction),
      relevant: a.relevant || b.relevant,
      small_effect: Boolean(a.small_effect || b.small_effect),
      link_only: Boolean(a.link_only || b.link_only),
      narrower_group: Boolean(a.narrower_group || b.narrower_group),
    });
  }
  return out;
}

/** Strong from one reader and Contradicts from the other: they read the claim in opposite ways. */
export const opposite = (a: Rating, b: Rating) => (a === "strong" && b === "contradicts") || (a === "contradicts" && b === "strong");

