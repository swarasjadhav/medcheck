// The two answers MedCheck gives: what the evidence says (the verdict) and how sure we can be of it
// (the confidence). They are separate: "Contradicted, high confidence" and "Contradicted, low
// confidence" are different answers. Code works both out (api/_lib/verdict.ts); no AI picks them.
export const VERDICTS = {
  supported: { label: "Supported", means: "Good studies in people consistently find what the claim says." },
  mostly_supported: { label: "Mostly Supported", means: "The evidence leans toward the claim, but the effect is small, holds only for some people, or the studies can't fully show cause." },
  mixed: { label: "Mixed Evidence", means: "Studies that tested the claim disagree with each other." },
  mostly_contradicted: { label: "Mostly Contradicted", means: "The evidence leans against the claim, with some studies that point the other way." },
  contradicted: { label: "Contradicted", means: "Good studies in people tested the claim and found it isn't so." },
  insufficient: { label: "Insufficient Evidence", means: "Too few good studies in people tested this claim. That doesn't mean it's false." },
};
export const CONFIDENCE = {
  high: { label: "High", means: "Several good studies agree. New research is unlikely to change the verdict." },
  moderate: { label: "Moderate", means: "The evidence is fairly good. New research could change the verdict." },
  low: { label: "Low", means: "The evidence has real gaps. New research is likely to change the verdict." },
  very_low: { label: "Very Low", means: "There is very little to go on." },
};
/** The verdict for a claim rated before verdicts were added. */
export const FROM_RATING = { strong: "supported", limited: "mostly_supported", contradicts: "contradicted" };
export const verdictLabel = (v) => VERDICTS[v]?.label ?? null;
export const confidenceLabel = (c) => CONFIDENCE[c]?.label ?? null;
