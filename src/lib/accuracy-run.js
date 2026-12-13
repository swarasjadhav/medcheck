// Runs the accuracy test one claim at a time from the Review screen, and keeps what it has done so
// far in this browser, so a dropped connection doesn't cost the claims already tested (and Google's
// daily limit along with them).
import { EVAL_CASES } from "./accuracy-score.js";

export const PROGRESS_KEY = "medcheck.accuracy-progress";

// The claims list itself, so saved progress from an older list of claims is never reused.
export const casesSignature = (cases = EVAL_CASES) => cases.map((c) => c.claim).join("\n");

/** What the waiting rules say for this error: { wait, reason } to try again, or null to stop. */
export function retryPlan(err, tries) {
  // Google's per-minute limit: wait a minute and run the same claim again, up to 3 times.
  // PubMed busy: same, so a PubMed outage is never scored as "no evidence".
  // Gemini slow or Google busy: same.
  if (err?.retry && tries < 3) return { wait: 60_000, reason: ["pubmed", "slow"].includes(err.reason) ? err.reason : "rate" };
  // No answer at all ("Failed to fetch": the connection dropped, the Wi-Fi blinked, the computer
  // slept), or Vercel's own gateway errors (500, 503, 504: the function crashed or ran out of time).
  // Try the same claim twice more, waiting 20 then 40 seconds.
  const lost = err?.network || [500, 503, 504].includes(err?.status);
  if (lost && tries < 2) return { wait: 20_000 * (tries + 1), reason: "connection" };
  return null;
}

/**
 * Runs cases from `startAt`, adding to `rows`.
 * call(index) -> row; sleep(ms); onProgress({ rows, index, waiting }); shouldStop() -> boolean;
 * save(rows) after each claim. Returns { rows, stoppedAt, error } (stoppedAt null when finished).
 * @param {{ call: (i: number) => Promise<any>, sleep: (ms: number) => Promise<any>, onProgress?: (p: any) => void,
 *   shouldStop?: () => boolean, save?: (rows: any[]) => void, rows?: any[], startAt?: number, cases?: { claim: string }[] }} opts
 * @returns {Promise<{ rows: any[], stoppedAt: number | null, error: any }>}
 */
export async function runAccuracy(opts) {
  const { call, sleep, onProgress = () => {}, shouldStop = () => false, save = () => {}, rows = [], cases = EVAL_CASES } = opts;
  const startAt = opts.startAt ?? rows.length;
  /** @type {any[]} */
  const done = [...rows];
  for (let i = startAt; i < cases.length; i++) {
    if (shouldStop()) return { rows: done, stoppedAt: i, error: null };
    onProgress({ rows: done, index: i, waiting: null });
    let row = null;
    for (let tries = 0; !row; tries++) {
      try {
        row = await call(i);
      } catch (e) {
        const plan = retryPlan(e, tries);
        if (!plan || shouldStop()) return { rows: done, stoppedAt: i, error: e };
        onProgress({ rows: done, index: i, waiting: plan.reason });
        await sleep(plan.wait);
        if (shouldStop()) return { rows: done, stoppedAt: i, error: null };
      }
    }
    done.push(row);
    save(done);
  }
  return { rows: done, stoppedAt: null, error: null };
}

/** Saved progress for this list of claims, or null. build: the deployment that made the rows. */
export function loadProgress(storage, build) {
  try {
    const saved = JSON.parse(storage?.getItem(PROGRESS_KEY) || "null");
    // Saved even when nothing finished yet, so a stop at claim 1 still shows Continue.
    if (!saved || saved.signature !== casesSignature() || !Array.isArray(saved.rows)) return null;
    if (saved.rows.length >= EVAL_CASES.length) return null;
    return { rows: saved.rows, sameBuild: Boolean(build) && saved.build === build, savedAt: saved.savedAt };
  } catch {
    return null;
  }
}

export function saveProgress(storage, rows, build, now = new Date()) {
  try {
    storage?.setItem(PROGRESS_KEY, JSON.stringify({ signature: casesSignature(), rows, build, savedAt: now.toISOString() }));
  } catch {
    // Storage full or blocked: the test still runs, it just can't continue later.
  }
}

export function clearProgress(storage) {
  try {
    storage?.removeItem(PROGRESS_KEY);
  } catch {
    // nothing to clear
  }
}

/** The whole result as plain text, for the "Copy results" button. score: scoreEval's answer, or null. */
export function resultsText(rows, score, labels = {}) {
  const name = (r) => (r ? labels[r] ?? r : "none");
  const out = [];
  if (score?.complete) {
    out.push(`MedCheck accuracy test: ${score.ok ? "Passed" : "Not passed"}`);
    out.push(`Strong and Contradicts mixed up: ${score.flips}; passed the double-check: ${score.passed}; rating matched the team: ${score.matched} of ${score.passed}; tricky claims through: ${score.trickyLeaks}; estimated cost: $${score.spent.toFixed(2)}`);
  } else {
    out.push(`MedCheck accuracy test: ${rows.length} claims tested so far (not finished)`);
  }
  rows.forEach((r, i) => {
    out.push("");
    out.push(`${i + 1}. ${r.claim}`);
    const ai = r.rating ? name(r.rating) : String(r.status ?? "").replaceAll("_", " ");
    const check = r.status === "ai_draft" ? (r.pass ? "passed the double-check" : "failed the double-check") : "";
    out.push(`   ${r.tricky ? "Tricky claim" : `Team: ${name(r.team)}`} | AI: ${ai}${r.checker_rating ? ` | Checker: ${name(r.checker_rating)}` : ""}${check ? ` | ${check}` : ""}`);
    if (r.short) out.push(`   Summary: ${r.short}`);
    if (r.reasons?.length) out.push(`   Why: ${r.reasons.join("; ")}`);
    if (r.trace?.length) out.push(`   How it was rated: ${r.trace.join(" / ")}`);
    if (r.sources?.length) out.push(`   Sources: ${r.sources.map((s) => s.url).join(" ")}`);
  });
  return out.join("\n");
}
