// Plain checks for volunteer submissions and the hours file. No network, so tests can run them.
import { noDashes } from "./no-dashes.js";

export const MINUTES_PER_APPROVED_CLAIM = 30;
const RATINGS = ["strong", "limited", "unclear", "contradicts"];

/** A link-safe id with a random ending, so a submission can never replace a published claim. */
export function claimSlug(claim, random = Math.random) {
  const words = String(claim).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  let base = "";
  for (const w of words) {
    if ((base ? base.length + 1 : 0) + w.length > 60) break;
    base = base ? `${base}-${w}` : w;
  }
  const tail = Array.from({ length: 5 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(random() * 32)]).join("");
  return `${base || "claim"}-${tail}`;
}

const trimmed = (v) => String(v ?? "").trim();
// Written text loses its em dashes (the team's style); titles and links stay exactly as given.
const prose = (v) => noDashes(trimmed(v)).trim();

/** Checks a submission and returns { errors, content }. content is what goes in the review queue. */
export function buildSubmission(form) {
  const errors = {};
  const claim = prose(form.claim);
  const short = prose(form.short);
  const explanation = prose(form.explanation);
  const limitations = prose(form.limitations);
  const wouldChange = prose(form.wouldChange);
  if (claim.length < 5 || claim.length > 200) errors.claim = "Write the claim in 5 to 200 characters.";
  if (short.length < 5 || short.length > 160) errors.short = "Write a one-line answer in 5 to 160 characters.";
  if (explanation.length < 40 || explanation.length > 2000) errors.explanation = "Explain what the studies found in 40 to 2,000 characters.";
  if (limitations.length < 10 || limitations.length > 1000) errors.limitations = "Describe the limits of the evidence in 10 to 1,000 characters.";
  if (wouldChange.length < 10 || wouldChange.length > 500) errors.wouldChange = "Say what new evidence would change the rating, in 10 to 500 characters.";
  if (!RATINGS.includes(form.verdict)) errors.verdict = "Pick a rating.";

  const sources = [];
  for (const s of form.sources || []) {
    if (s.pmid) {
      if (!s.checked) { errors.sources = "Check each PubMed ID before you submit."; continue; }
      sources.push({ title: s.title, publisher: s.journal || null, year: s.year ?? null, url: s.url, pmid: s.pmid, study_type: s.study_type || null });
    } else {
      const url = trimmed(s.url);
      const title = trimmed(s.title);
      const year = s.year === "" || s.year == null ? null : Number(s.year);
      let ok = false;
      try { ok = new URL(url).protocol === "https:"; } catch { ok = false; }
      if (!ok || title.length < 3 || (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100))) {
        errors.sources = "Each link needs a title, an https:// address and, if you add one, a 4-digit year.";
        continue;
      }
      sources.push({ title, publisher: trimmed(s.publisher) || null, year, url, pmid: null, study_type: null });
    }
  }
  if (sources.length === 0 && !errors.sources) errors.sources = "Add at least one source.";
  if (sources.length > 10) errors.sources = "Use 10 sources or fewer.";

  if (Object.keys(errors).length) return { errors, content: null };
  return {
    errors,
    content: {
      claim, aliases: [], verdict: form.verdict, short, explanation, limitations,
      would_change: wouldChange, caution: null, sources,
    },
  };
}

/** Rows of cells as a spreadsheet file (CSV). */
export function csv(rows) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheet formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

/** The hours log as a spreadsheet file (CSV) the team can send to HOSA. */
export function hoursCsv(rows) {
  const head = ["Name", "School", "Email", "Status", "Claims submitted", "Claims approved", "Hours"];
  const lines = rows.map((r) => [r.display_name, r.school, r.email, r.status, r.submitted, r.approved, r.hours]);
  return csv([head, ...lines]);
}
