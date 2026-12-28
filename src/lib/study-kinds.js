// The kinds of studies behind a rating, strongest first, with what each one is in plain words.
// Only counts what a claim's own sources say they are.
const KINDS = [
  { type: "Meta-analysis", one: "meta-analysis", many: "meta-analyses", means: "Adds up the results of many studies" },
  { type: "Systematic review", one: "systematic review", many: "systematic reviews", means: "Finds and weighs every good study" },
  { type: "Guideline", one: "guideline", many: "guidelines", means: "Advice from a medical expert group" },
  { type: "Randomized trial", one: "randomized trial", many: "randomized trials", means: "Compares groups picked by chance" },
  { type: "Cohort study", one: "cohort study", many: "cohort studies", means: "Follows people over time" },
  { type: "Review", one: "review", many: "reviews", means: "Experts sum up the research" },
];

/** [{ type, count, name, means }] for the sources that say what kind of study they are. */
export function studyKinds(sources = []) {
  return KINDS.map((k) => {
    const count = sources.filter((s) => s.type === k.type).length;
    return { type: k.type, count, name: count === 1 ? k.one : k.many, means: k.means };
  }).filter((k) => k.count > 0);
}

/** What a kind of study is, in plain words, or null when we don't have it. */
export const kindMeans = (type) => KINDS.find((k) => k.type === type)?.means ?? null;
