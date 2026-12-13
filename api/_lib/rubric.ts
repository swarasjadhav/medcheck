// The rating rubric. Code, not AI, picks the rating from the AI's study notes.
// These weights and cutoffs are a STARTING POINT for the team to agree on.
// Once agreed, publish them on the "How we rate" page so anyone can check a rating.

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

export function rate(notes: StudyNote[]): { rating: Rating; trace: string[] } {
  const used = notes.filter((s) => s.relevant && s.humans && weight(s) > 0);
  const trace: string[] = [];
  let support = 0, against = 0, total = 0;
  let strongAgainst = false;
  let sitesAgainst = 0;

  for (const s of used) {
    const w = weight(s);
    total += w;
    if (s.direction === "supports") support += w;
    if (isAgainst(s)) {
      against += w;
      // Only a clear result counts as strong evidence that the claim is false. A good study that found
      // no effect in just some groups, or only a small difference, doesn't show the claim is false.
      if (w >= 3 && !s.small_effect) strongAgainst = true;
      if (s.design === "health_site") sitesAgainst++;
    }
    if (s.direction === "mixed") {
      support += w / 2;
      against += w / 2;
    }
    trace.push(noteLine(s));
  }
  // Two or more health organizations saying the claim is wrong counts as good evidence against.
  if (sitesAgainst >= 2) strongAgainst = true;

  // Strong needs a review or guideline, or three or more large trials ("several"), that support the claim with more than
  // a small effect, and the good studies have to agree: at least 3 of every 4 good studies that
  // found a direction support the claim.
  const goodFor = used.filter((s) => isGood(s) && s.direction === "supports");
  const goodAgainst = used.filter((s) => isGood(s) && isAgainst(s));
  // Studies that only found a link can't show cause ("Limited: comes mostly from observational
  // studies"), so they never count as the key support for Strong.
  const clearFor = goodFor.filter((s) => !s.small_effect && !s.link_only);
  const keySupport = clearFor.some((s) => HIGH_QUALITY.includes(s.design)) || clearFor.filter((s) => s.design === "rct").length >= 3;
  const consistent = goodFor.length >= 3 * goodAgainst.length;
  const mostlySmall = goodFor.length > 0 && goodFor.filter((s) => !s.small_effect).length * 2 < goodFor.length;
  const mostlyLinks = goodFor.length > 0 && goodFor.filter((s) => !s.link_only).length * 2 < goodFor.length;
  // For Contradicts, a good study that found a real effect in some people also means the good
  // studies don't agree that the claim is false.
  const goodSomeFor = used.filter((s) => isGood(s) && s.direction === "mixed" && s.small_effect);
  trace.push(`Support ${support}, against ${against}, total ${total}; good studies: ${goodFor.length} for, ${goodAgainst.length} against`);

  if (total < 3) return { rating: "unclear", trace: [...trace, "Too little good evidence, so: Unclear"] };
  // Contradicts mirrors Strong: the good studies have to agree, at least 3 of every 4 good studies
  // that found a direction going against the claim.
  if (against >= 2 * support && strongAgainst && goodAgainst.length >= 3 * (goodFor.length + goodSomeFor.length)) {
    return { rating: "contradicts", trace: [...trace, "Good evidence against, so: Contradicts"] };
  }
  if (keySupport && consistent && !mostlySmall && support >= 6 && support >= 2 * against) {
    return { rating: "strong", trace: [...trace, "Good studies, including a review, guideline or several large trials, consistently support it, so: Strong"] };
  }
  if (support > against) {
    const why = mostlySmall ? "the good studies mostly found a small effect or one only in some people"
      : mostlyLinks ? "the support comes mostly from studies that only found a link, which can't show cause"
      : !keySupport ? "there's no supporting review, guideline or set of several large trials"
      : "the good studies don't agree consistently enough";
    return { rating: "limited", trace: [...trace, `More support than not, but ${why}, so: Limited`] };
  }
  // The Limited definition: "some good evidence, but the effect is small or applies only to some
  // people". Two or more good studies finding just that, with none finding a clear effect, is
  // that pattern, even when other studies found no effect overall.
  const smallGood = used.filter((s) => isGood(s) && s.small_effect && (s.direction === "supports" || s.direction === "mixed"));
  if (smallGood.length >= 2 && clearFor.length === 0) {
    return { rating: "limited", trace: [...trace, `${smallGood.length} good studies found an effect that is small or only in some people, so: Limited`] };
  }
  return { rating: "unclear", trace: [...trace, "Evidence is mixed, so: Unclear"] };
}
