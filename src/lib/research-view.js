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
    text: d.status === "ok" ? `searched, ${n(d.found, "record")} found`
      : d.status === "partial" ? `answered only some searches (${PROBLEMS[d.problem] || "it didn't answer"}), ${n(d.found, "record")} found`
      : `not searched: ${PROBLEMS[d.problem] || "it didn't answer"}`,
  }));
}

/** The counts, in the order a paper goes through them. Counts the record doesn't have are left out. */
export function coverageLines(c = {}, trials = null) {
  return [
    ["Records found", c.discovered], ["Repeats removed", c.duplicates], ["Papers screened", c.screened],
    ["Close enough to the claim to be worth reading", c.relevant], ["Picked as the best matches", c.read],
    ["Read with open full text (the rest from their abstracts)", c.full_text],
    ["Found but past our limit, so not screened", c.over_limit || null], ["Registered trials found", trials],
  ].filter(([, v]) => typeof v === "number").map(([label, v]) => ({ label, value: v.toLocaleString("en-US") }));
}

/** The few counts shown above a search's results. The full list is under Search Transparency. */
export function coverageSummary(research) {
  const c = research?.coverage || {};
  const answered = (research?.databases || []).filter((d) => d.status === "ok" || d.status === "partial").length;
  return [["Databases searched", answered || null], ["Records found", c.discovered], ["Repeats removed", c.duplicates], ["Papers screened", c.screened], ["Best matches", c.read]]
    .filter(([, v]) => typeof v === "number").map(([label, v]) => ({ label, value: v.toLocaleString("en-US") }));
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
