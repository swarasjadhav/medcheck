// The "Evidence breakdown" and "What changed" parts of a claim page, worked out in code.
// No AI, nothing sent anywhere. The claim page, the How we rate page and the tests use these.
import { EVIDENCE_LEVELS } from "../evidence-levels.js";

// What a source found, compared with the claim as written. Set by the team, or by the AI
// drafter's study notes (which the team checks before anything is published).
export const FINDINGS = {
  supports: { label: "Points toward the claim", short: "toward" },
  against: { label: "Points against the claim", short: "against" },
  mixed: { label: "Mixed or no clear answer", short: "mixed" },
};
export const FINDING_ORDER = ["supports", "against", "mixed"];

// The AI drafter's study directions, folded into the three findings people see.
export function findingFromDirection(direction) {
  if (direction === "supports") return "supports";
  if (direction === "contradicts" || direction === "no_effect") return "against";
  if (direction === "mixed" || direction === "unclear") return "mixed";
  return null;
}

const REVIEW_WORDS = /\b(systematic review|meta-analys[ie]s|review of|cochrane|guideline)/i;

export function isReviewSource(source) {
  return REVIEW_WORDS.test(`${source?.type || ""} ${source?.title || ""} ${source?.publisher || ""}`);
}

/**
 * Groups a claim's sources by what they found, and says in plain words how much evidence
 * the page rests on. Sources nobody has tagged yet go in `untagged`, so nothing is ever
 * shown as agreeing or disagreeing unless a person or the checked study notes said so.
 */
export function breakdown(sources = []) {
  const groups = { supports: [], against: [], mixed: [] };
  const untagged = [];
  for (const s of sources) {
    if (s && FINDINGS[s.finding]) groups[s.finding].push(s);
    else untagged.push(s);
  }
  const tagged = sources.length - untagged.length;
  const counts = FINDING_ORDER.filter((f) => groups[f].length).map((f) => `${groups[f].length} ${FINDINGS[f].short}`);
  const summary = tagged
    ? `${sources.length} ${sources.length === 1 ? "source" : "sources"}: ${counts.join(", ")}${untagged.length ? `, ${untagged.length} not sorted yet` : ""}.`
    : null;

  let note = null;
  if (sources.length === 1) {
    note = isReviewSource(sources[0])
      ? "This rating is based on one review or guideline, which draws on many studies."
      : "This rating is based on a single source. One source is rarely the final word, so the rating could change as more research comes out.";
  }
  const hasConflict = groups.supports.length > 0 && groups.against.length > 0;
  return { groups, untagged, tagged, summary, note, hasConflict };
}

const DAY = 24 * 60 * 60 * 1000;

/** True when a claim's last full review is more than `days` old. Claims with no date are left alone. */
export function isDueForReview(reviewedOn, today = new Date(), days = 365) {
  if (!reviewedOn) return false;
  const t = Date.parse(`${reviewedOn}T00:00:00Z`);
  if (Number.isNaN(t)) return false;
  return today.getTime() - t > days * DAY;
}

/** One correction, said plainly. A rating change always names both ratings. */
export function describeCorrection(c) {
  const from = EVIDENCE_LEVELS[c.oldVerdict]?.label;
  const to = EVIDENCE_LEVELS[c.newVerdict]?.label;
  const rating = from && to && from !== to ? `Rating changed from ${from} to ${to}.` : "";
  return [rating, c.note || ""].filter(Boolean).join(" ") || "We updated this page.";
}

/** Database rows to the shape the screens use, newest first. */
export function rowToCorrection(row) {
  return { changedOn: row.changed_on, oldVerdict: row.old_verdict || null, newVerdict: row.new_verdict || null, note: row.note || null };
}

/** Every correction across all claims, newest first, for the public list. */
export function allCorrections(topics = [], max = 20) {
  return topics
    .flatMap((t) => (t.corrections || []).map((c) => ({ ...c, topic: t })))
    .sort((a, b) => String(b.changedOn).localeCompare(String(a.changedOn)))
    .slice(0, max);
}

export function formatDate(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}
