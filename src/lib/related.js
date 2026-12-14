// Related claims: other reviewed claims that share words with this one. Runs on the device from
// the claims already loaded, so it costs nothing and needs no AI.
import { searchTopics } from "./search.js";

export function relatedClaims(topics, text, excludeId = null, max = 3) {
  if (!text || !topics?.length) return [];
  const { results } = searchTopics(topics, text);
  return results.filter((t) => t.id !== excludeId).slice(0, max);
}
