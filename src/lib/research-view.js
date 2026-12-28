// Plain words for the research record (api/_lib/evidence.ts), for ResearchDetails.jsx. Every number
// shown comes from the record. When the record doesn't have one, nothing is shown in its place.
const PROBLEMS = {
  rate_limited: "it was too busy", timeout: "it took too long", unavailable: "it didn't answer",
  bad_query: "it couldn't read the search", restricted: "it refused the search",
};
const n = (v, one, many = `${one}s`) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;

/** One line for each database that was asked. */
export function databaseLines(databases = []) {
  return databases.map((d) => ({
    name: d.name, ok: d.status === "ok",
    text: d.status === "ok" ? `searched, ${n(d.found, "record")} ${d.cut_off ? "taken. More matched, and we take the closest" : "found"}`
      : d.status === "partial" ? `answered only some searches (${PROBLEMS[d.problem] || "it didn't answer"}), ${n(d.found, "record")} found`
      : `not searched: ${PROBLEMS[d.problem] || "it didn't answer"}`,
  }));
}

/** What one search brought back. `matched` is how many records the database has for it, when it says. */
export const queryCount = (q) => q.found === null ? "didn't work" : q.matched > q.found ? `${n(q.matched, "record")} matched, closest ${q.found} taken` : `${q.found} found`;

/** The counts, in the order a paper goes through them. Counts the record doesn't have are left out. */
export function coverageLines(c = {}, trials = null) {
  return [
    ["Records found", c.discovered], ["Repeats removed", c.duplicates], ["Papers screened", c.screened],
    ["Close enough to the claim to be worth reading", c.relevant], ["Picked as the best matches", c.read],
    ["Read with open full text (the rest from their abstracts)", c.full_text],
    ["Found but past our limit, so not screened", c.over_limit || null], ["Registered trials found", trials],
  ].filter(([, v]) => typeof v === "number").map(([label, v]) => ({ label, value: v.toLocaleString("en-US") }));
}

/** How the question was read: each idea in it, with a few of the other names searched for. Plurals the
 *  search adds by itself ("coffees") aren't worth showing. */
export function readAs(ideas = []) {
  return ideas.map((names) => {
    const [name, ...others] = names.filter((x, i) => !names.some((y, j) => j !== i && x === `${y}s`));
    return { name: name ?? names[0], others: others.slice(0, 4) };
  }).filter((x) => x.name);
}

/** The path from every record found to the papers that matter, for the chart. A step the record doesn't
 *  have is left out, and a search that didn't finish isn't drawn at all: its numbers would mislead.
 *  `share` is the bar's length, next to the first step. */
export function searchPath(research, assessment = null) {
  const c = research?.coverage || {};
  if (research?.complete === false) return [];
  const steps = [
    ["Records found", c.discovered], ["Screened, with repeats removed", c.screened], ["Close to this claim", c.relevant],
    [assessment ? "Read for this rating" : "Best matches", c.read], ["Counted toward the verdict", assessment?.counts?.counted],
  ].filter(([, v]) => typeof v === "number");
  if (steps.length < 2 || !steps[0][1]) return [];
  return steps.map(([label, v]) => ({ label, count: v, value: v.toLocaleString("en-US"), share: Math.min(1, v / steps[0][1]) }));
}

const KIND_GROUPS = [
  { id: "reviews", label: "Reviews and guidelines", means: "Weigh many studies together", kinds: ["Meta-analysis", "Systematic review", "Guideline"] },
  { id: "trials", label: "Trials", means: "Test something and compare the results", kinds: ["Randomized trial", "Clinical trial"] },
  { id: "watched", label: "Studies that watched people", means: "Can find a link, but not prove a cause", kinds: ["Observational study", "Case report"] },
  { id: "lab", label: "Lab and animal studies", means: "Can't show what happens in people's daily lives", kinds: ["Lab study", "Animal study"] },
];
const OTHER_KINDS = { id: "other", label: "Other papers", means: "Overviews, papers other scientists haven't checked yet, and papers that don't say what kind they are" };
/** The best matches, counted by kind of study. */
export function kindsOfPapers(papers = []) {
  const read = papers.filter((p) => p.read);
  const known = KIND_GROUPS.map(({ kinds, ...g }) => ({ ...g, count: read.filter((p) => kinds.includes(p.kind)).length }));
  const other = read.length - known.reduce((n, g) => n + g.count, 0);
  return [...known, { ...OTHER_KINDS, count: other }].filter((g) => g.count > 0).map((g) => ({ ...g, share: g.count / read.length }));
}

/** How much research there is on an unrated claim, for the top of a search: counts, never a verdict. Only
 *  papers that name everything in the claim are counted. null when the search didn't finish or found none. */
export function evidenceSummary(research) {
  if (!research || research.complete === false) return null;
  const close = (research.papers || []).filter((p) => p.read && p.role === "direct" && p.notice?.kind !== "retracted");
  if (!close.length) return null;
  const of = (id) => close.filter((p) => KIND_GROUPS.find((g) => g.id === id).kinds.includes(p.kind)).length;
  const reviews = of("reviews"), trials = of("trials"), watched = of("watched");
  const years = close.map((p) => p.year).filter(Boolean);
  const other = close.length - reviews - trials - watched;
  return {
    total: close.length, newest: years.length ? Math.max(...years) : null,
    counts: [
      { id: "reviews", count: reviews, label: reviews === 1 ? "review" : "reviews", means: "weigh many studies together" },
      { id: "trials", count: trials, label: trials === 1 ? "trial" : "trials", means: "test it and compare the results" },
      { id: "watched", count: watched, label: watched === 1 ? "study that watched people" : "studies that watched people", means: "can find a link, not prove a cause" },
      { id: "other", count: other, label: other === 1 ? "other paper" : "other papers", means: "lab work, overviews and the rest" },
    ].filter((x) => x.count > 0),
    note: reviews ? "Reviews are the best place to start, because they weigh many studies together."
      : trials ? "We didn't find a review that weighs all the studies together, so look at the trials first."
      : watched ? "We didn't find a trial or a review. Studies that only watch people can't prove one thing causes another."
      : "We didn't find a review, a trial or a study that followed people, so there's little to go on yet.",
  };
}

/** What the counted studies found. Only a rated claim has this. */
export function findingsOf(assessment) {
  const c = assessment?.counts;
  if (!c?.counted) return [];
  return [["supports", "Support the claim", "strong"], ["against", "Go against the claim", "contradicts"], ["mixed", "Mixed results", "unclear"], ["unclear", "No clear answer", "unclear"]]
    .filter(([k]) => c[k] > 0).map(([id, label, level]) => ({ id, label, level, count: c[id], share: c[id] / c.counted }));
}

/** What this search can't tell you, worked out from the record. `rated`: the claim already has a rating. */
export function searchLimits(research, rated = false) {
  const c = research?.coverage;
  if (!c) return [];
  if (research.complete === false) return ["The search didn't finish, so studies are missing. Try again before you draw anything from it."];
  const kinds = Object.fromEntries(kindsOfPapers(research.papers).map((k) => [k.id, k.count]));
  const retracted = (c.left_out || []).filter((x) => x.reason.startsWith("Retracted")).reduce((t, x) => t + x.count, 0);
  return [
    !rated && "No one has weighed these studies yet, so there's no rating and no confidence level.",
    c.read > 0 && kinds.lab * 2 >= c.read && `${kinds.lab} of the ${n(c.read, "best match", "best matches")} are lab or animal studies, which can't show what happens in people's daily lives.`,
    c.read > 0 && !kinds.reviews && "None of the best matches is a review that weighs many studies together.",
    c.read > 0 && !c.full_text && "We used each paper's own summary (its abstract), not the full paper.",
    research.databases?.some((d) => d.cut_off) && "Some searches matched more records than we take, so we took the closest ones. A useful study can be missed.",
    c.over_limit > 0 && `${n(c.over_limit, "more record was", "more records were")} found than we screen for one claim.`,
    retracted > 0 && `${n(retracted, "retracted paper was", "retracted papers were")} found and left out.`,
  ].filter(Boolean);
}

/** The first few links to show: up to two plain-language health pages, then the best-matching studies,
 *  each in the order the server ranked them. Registered trials have no results, so they come last. */
export function topLinks(links = [], limit = 5) {
  const pages = links.filter((l) => l.source === "MedlinePlus" || l.source === "Health website");
  const trials = links.filter((l) => l.source === "ClinicalTrials.gov");
  const studies = links.filter((l) => !pages.includes(l) && !trials.includes(l));
  return [...pages.slice(0, 2), ...studies, ...pages.slice(2), ...trials].slice(0, limit);
}

const FINDINGS = { supports: "Supports the claim", against: "Goes against the claim", mixed: "Mixed results", unclear: "No clear answer" };
/** Papers grouped the way people need them: tests of the claim, disagreeing ones, background, the rest. */
export function groupPapers(papers = [], rated = false) {
  const read = papers.filter((p) => p.read);
  const conflicting = read.filter((p) => p.conflicting);
  const direct = read.filter((p) => p.role === "direct" && !p.conflicting);
  return [
    { id: "direct", title: rated ? "Counted toward the verdict" : "Closest to this claim", list: direct },
    { id: "conflicting", title: "Counted, and disagree with the others", list: conflicting },
    { id: "context", title: "Background (doesn't decide the verdict)", list: read.filter((p) => p.role === "context") },
    { id: "out", title: "Left out", list: papers.filter((p) => !p.read) },
  ].filter((g) => g.list.length);
}
export const paperLine = (p) => [p.kind === "Study" ? null : p.kind, p.journal, p.year, p.text === "full text" ? "full text read" : null, FINDINGS[p.finding]].filter(Boolean).join(" · ");
export const NOTICES = { retracted: "Retracted", concern: "Journal warning", corrected: "Corrected since", updated: "Newer version exists" };

export function when(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
export const scholarUrl = (claim) => `https://scholar.google.com/scholar?q=${encodeURIComponent(String(claim).trim())}`;
