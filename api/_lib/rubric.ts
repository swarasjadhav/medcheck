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

export function rate(notes: StudyNote[]): { rating: Rating; trace: string[] } {
  const used = notes.filter((s) => s.relevant && s.humans && weight(s) > 0);
  const trace: string[] = [];
  let support = 0, against = 0, total = 0;
  let strongSupport = false, strongAgainst = false;
  let sitesAgainst = 0;

  for (const s of used) {
    const w = weight(s);
    total += w;
    if (s.direction === "supports") {
      support += w;
      if (HIGH_QUALITY.includes(s.design)) strongSupport = true;
    }
    if (s.direction === "contradicts" || s.direction === "no_effect") {
      against += w;
      if (w >= 3) strongAgainst = true;
      if (s.design === "health_site") sitesAgainst++;
    }
    if (s.direction === "mixed") {
      support += w / 2;
      against += w / 2;
    }
    trace.push(`${s.design === "health_site" ? "Website" : "PMID"} ${s.pmid}: ${s.design.replaceAll("_", " ")}, weight ${w}, ${s.direction.replace("_", " ")}`);
  }
  // Two or more health organizations saying the claim is wrong counts as good evidence against.
  if (sitesAgainst >= 2) strongAgainst = true;
  trace.push(`Support ${support}, against ${against}, total ${total}`);

  if (total < 3) return { rating: "unclear", trace: [...trace, "Too little good evidence, so: Unclear"] };
  if (against >= 2 * support && strongAgainst) return { rating: "contradicts", trace: [...trace, "Good evidence against, so: Contradicts"] };
  if (support >= 3 * against && strongSupport && support >= 6) return { rating: "strong", trace: [...trace, "Consistent support including a review or guideline, so: Strong"] };
  if (support > against) return { rating: "limited", trace: [...trace, "More support than not, but not enough for Strong, so: Limited"] };
  return { rating: "unclear", trace: [...trace, "Evidence is mixed, so: Unclear"] };
}
