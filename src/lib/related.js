// Related claims: other reviewed claims that share words with this one. Runs on the device from
// the claims already loaded, so it costs nothing and needs no AI.
import { searchTopics } from "./search.js";

const COMMON = new Set(("the and you your are can for its not too get use how why who does did has had was were will with " +
  "that this from have make makes made cause causes help helps really true is it be do a an of to in on at or by if " +
  "about after any all also always bad good best better more most much many some every each your people body health " +
  "healthy day daily lot lots").split(" "));
/** Content words, roughly singular ("teas" and "tea" match). */
const words = (text) => new Set((String(text).toLowerCase().match(/[a-z]{3,}/g) || [])
  .filter((w) => !COMMON.has(w)).map((w) => (w.length > 4 ? w.replace(/(es|s)$/, "") : w.replace(/s$/, ""))));

/** strict: only claims that share at least 2 content words with the text, so a search about green
 *  tea bags and dark circles doesn't suggest detox teas or blue light. Used under AI answers. */
export function relatedClaims(topics, text, excludeId = null, max = 3, { strict = false } = {}) {
  if (!text || !topics?.length) return [];
  const { results } = searchTopics(topics, text);
  const mine = words(text);
  const close = (t) => {
    const theirs = words(`${t.claim} ${(t.aliases || []).join(" ")}`);
    return [...mine].filter((w) => theirs.has(w)).length >= 2;
  };
  return results.filter((t) => t.id !== excludeId && (!strict || close(t))).slice(0, max);
}
