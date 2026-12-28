// Does the one-line summary say the same thing as the rating? The rating comes from code (the study
// notes, rubric.ts) and the summary from the AI (the abstracts), so when they disagree one of them is
// wrong. Used in three places: while drafting (agent.ts rewrites or stops the draft), in the
// double-check (verify.ts fails it), and on the team's draft card (ReviewScreen.jsx shows a warning
// and asks for a reason before approving). Plain code, no AI.

/** A claim that only says two things are linked, not that one causes the other. */
export const LINK_CLAIM = /\b(linked|associated|related|tied|connected|correlated)\s+(to|with)\b/i;

export const SAYS_NOT_SUPPORTED = /\b(does not|doesn't|do not|don't|did not|didn't|fails? to|no|not|little|lack of)\s+(\w+\s+){0,3}(support|evidence|proof|show|shows|prove|proven|backed)\b|\bnot supported\b|\bunsupported\b|\bno (clear |good |strong |reliable )?(link|effect|benefit)\b/i;
export const SAYS_UNCLEAR = /\b(unclear|mixed|inconsistent|inconclusive|not clear|uncertain|conflicting|not (consistently|always))\b/i;
/** Words that only fit a weaker rating than Strong: maybe, only some people, a small or weak effect. */
export const SAYS_HEDGED = /\b(suggests?|may|might|could|possibly|potential(ly)?|limited|weak|small|modest|some (people|populations|groups|individuals|studies)|in some|certain (people|groups|populations))\b/i;
/** Says plainly that research goes against the claim (not just that there is little research). */
export const SAYS_AGAINST = /\b(does not|doesn't|do not|don't|did not|didn't)\s+(\w+\s+){0,2}(support|show|cause|prove)\b|\bnot supported\b|\bunsupported\b/i;
/** Says there is little research, which is what Unclear means. */
export const SAYS_FEW = /\b(few|little|limited|not enough|too small|small number|almost no|no strong|no good|weak)\b/i;
/** Other plain ways a summary says the research doesn't settle a claim. */
const SAYS_UNSETTLED = /\b(insufficient|inadequate|var(y|ies|ied)|disagree|differ|not (directly |specifically )?(address|test|tested|studied|settled)|isn't known|not known|more (research|studies|evidence) (is|are) needed)\b/i;
/** True when a one-line summary says the evidence is unclear, mixed or thin, which "Unclear" means. @param {string} short */
export const saysUnclear = (short) => SAYS_UNCLEAR.test(short) || SAYS_FEW.test(short) || SAYS_UNSETTLED.test(short);
/** Link words: a study that only found a link can't show cause. */
export const SAYS_LINK = /\b(linked|associated|association|tied to|correlat\w*|connection)\b/i;

/**
 * A plain-words problem when the one-line summary doesn't fit the rating, or null.
 * @param {string} short @param {string} rating @param {{ claim?: string }} [opts]
 * @returns {string | null}
 */
export function summaryContradictsRating(short, rating, opts = {}) {
  const s = String(short || "");
  const linkClaim = LINK_CLAIM.test(String(opts.claim || ""));
  if (rating === "strong") {
    if (SAYS_NOT_SUPPORTED.test(s) || SAYS_UNCLEAR.test(s)) {
      return "The summary says the studies don't clearly back the claim, but the rating from the study notes is Strong.";
    }
    if (SAYS_HEDGED.test(s) || (!linkClaim && SAYS_LINK.test(s))) {
      return "The summary hedges (a link, a maybe, or only some people), which fits Limited or Unclear, but the rating from the study notes is Strong.";
    }
  }
  if (rating === "limited" && SAYS_NOT_SUPPORTED.test(s) && !SAYS_UNCLEAR.test(s)) {
    return "The summary says the studies don't back the claim, but the rating from the study notes is Limited (some support).";
  }
  if (rating === "unclear" && SAYS_AGAINST.test(s) && !SAYS_UNCLEAR.test(s) && !SAYS_FEW.test(s)) {
    return "The summary says research doesn't support the claim, which reads like False, but the rating from the study notes is Unclear.";
  }
  if (rating === "contradicts" && SAYS_UNCLEAR.test(s) && !SAYS_NOT_SUPPORTED.test(s)) {
    return "The summary says the evidence is unclear, but the rating from the study notes is Contradicts (False).";
  }
  return null;
}
