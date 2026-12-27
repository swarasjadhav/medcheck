// The words a claim is about, in the form research papers use. Shared by every search.

const STOP = new Set(("the and you your are can for its not too get use how why who does did has had was were will with " +
  "that this from have make makes made cause causes help helps really true is it be do a an of to in on at or by if " +
  "about after any all also always bad good best better more most much many some every each lot lots thing things people " +
  "say says said hear heard someone everyone actually ever never just very than then there they them what when which " +
  "while would could should into over been being").split(" "));

// Everyday words research papers don't use. "kids" finds parenting programs; "children" finds the
// studies. Each is swapped for the word papers use before any search.
const PAPER_WORDS: Record<string, string> = {
  kids: "children", kid: "child", kiddos: "children", toddlers: "toddlers", teens: "adolescents", teen: "adolescent",
  teenagers: "adolescents", teenager: "adolescent", babies: "infants", baby: "infant", moms: "mothers", mom: "mother",
  tummy: "abdominal", belly: "abdominal", pimples: "acne", zits: "acne", veggies: "vegetables", carbs: "carbohydrates",
  meds: "medications", shots: "vaccines", vax: "vaccines", weed: "cannabis", vaping: "e-cigarettes", vapes: "e-cigarettes",
  booze: "alcohol", workout: "exercise", workouts: "exercise", hyper: "hyperactivity",
};

/** The words that say what the claim is about: 3 letters or more, common words left out. Pure. */
export function quickWords(claim: string, max = 5): string[] {
  const words = (claim.toLowerCase().replace(/[’']/g, "").match(/[a-z][a-z0-9-]{2,}/g) ?? []).map((w) => PAPER_WORDS[w] ?? w);
  const kept = [...new Set(words.filter((w) => !STOP.has(w)))].slice(0, max);
  // Everyday questions like "is sugar bad for you" or "are vegetables good" leave one real word once
  // the common words are gone. They're asking about health in general, so search that word with
  // "health" (sugar AND health) instead of finding nothing.
  return kept.length === 1 ? [kept[0], "health"] : kept;
}

/** A page counts only when it names most of the claim's words, so a search on "gum" doesn't bring up gum disease. Pure. */
export function aboutClaim(text: string, words: string[]): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const hits = words.filter((w) => t.includes(` ${w}`)).length;
  return hits >= Math.min(words.length, Math.max(2, Math.ceil(words.length * 0.75)));
}
