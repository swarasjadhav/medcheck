// Runs the accuracy test one claim at a time from the Review screen, and keeps what it has done so
// far in this browser, so a dropped connection doesn't cost the claims already tested (and Google's
// daily limit along with them).
import { EVAL_CASES } from "./accuracy-score.js";

export const PROGRESS_KEY = "medcheck.accuracy-progress";
export const LAST_RUN_KEY = "medcheck.accuracy-last-run";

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

/** The server answers within 300 seconds or not at all. */
export const GIVE_UP_MS = 320_000;
/** Each press of the button pauses after about this much, so a test left alone can't use up the credit. */
export const PAUSE_AFTER_USD = 1;

/**
 * Waits for `work`, but gives up when it takes too long or someone presses Stop. A request that was open
 * when the computer slept can wait forever. The clock is read again and again, because a single long
 * timer stands still during sleep.
 * @template T
 * @param {Promise<T>} work
 * @param {{ shouldStop?: () => boolean, ms?: number, every?: number, now?: () => number }} [opts]
 * @returns {Promise<T>}
 */
export function orGiveUp(work, { shouldStop = () => false, ms = GIVE_UP_MS, every = 1000, now = Date.now } = {}) {
  const started = now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (!shouldStop() && now() - started < ms) return;
      clearInterval(timer);
      reject(Object.assign(new Error("The server didn't answer in time."), { network: true }));
    }, every);
    work.then(resolve, reject).finally(() => clearInterval(timer));
  });
}

/** Runs `work` only if no other tab of this browser is running the test. Returns false when one is. */
export async function onlyOneTab(work, locks = globalThis.navigator?.locks) {
  if (!locks) { await work(); return true; }
  return locks.request("medcheck-accuracy-test", { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await work();
    return true;
  });
}

/**
 * Runs cases from `startAt`, adding to `rows`.
 * call(index) -> row; sleep(ms); onProgress({ rows, index, waiting }); shouldStop() -> boolean;
 * save(rows) after each claim. Pauses once the claims run now cost maxSpend dollars.
 * Returns { rows, stoppedAt, error, paused } (stoppedAt null when finished).
 * @param {{ call: (i: number) => Promise<any>, sleep: (ms: number) => Promise<any>, onProgress?: (p: any) => void,
 *   shouldStop?: () => boolean, save?: (rows: any[]) => void, rows?: any[], startAt?: number, cases?: { claim: string }[], maxSpend?: number }} opts
 * @returns {Promise<{ rows: any[], stoppedAt: number | null, error: any, paused?: boolean }>}
 */
export async function runAccuracy(opts) {
  const { call, sleep, onProgress = () => {}, shouldStop = () => false, save = () => {}, rows = [], cases = EVAL_CASES, maxSpend = Infinity } = opts;
  let spent = 0;
  const startAt = opts.startAt ?? rows.length;
  /** @type {any[]} */
  const done = [...rows];
  for (let i = startAt; i < cases.length; i++) {
    if (shouldStop()) return { rows: done, stoppedAt: i, error: null };
    const got = await runOne(i, { call, sleep, shouldStop, onWait: (waiting) => onProgress({ rows: done, index: i, waiting }), onStart: () => onProgress({ rows: done, index: i, waiting: null }) });
    if (!got.row) return { rows: done, stoppedAt: i, error: got.error };
    done.push(got.row);
    save(done);
    spent += got.row.cost_usd ?? 0;
    if (spent >= maxSpend && i + 1 < cases.length) return { rows: done, stoppedAt: i + 1, error: null, paused: true };
  }
  return { rows: done, stoppedAt: null, error: null };
}

/** One claim, with the waiting rules. Returns { row } or { row: null, error }. */
async function runOne(i, { call, sleep, shouldStop, onWait, onStart }) {
  for (let tries = 0; ; tries++) {
    onStart();
    try {
      return { row: await call(i), error: null };
    } catch (e) {
      if (shouldStop()) return { row: null, error: null };
      const plan = retryPlan(e, tries);
      if (!plan) return { row: null, error: e };
      onWait(plan.reason);
      await sleep(plan.wait);
      if (shouldStop()) return { row: null, error: null };
    }
  }
}

/** A claim worth retesting: a team claim that didn't pass with the team's rating, or a tricky claim that got through. */
export function needsRetest(row) {
  if (row.tricky) return Boolean(row.pass);
  if (!["ai_draft", "no_evidence", "failed_validation"].includes(row.status)) return false;
  return !(row.pass && row.rating === row.team);
}

/**
 * Practice retest: runs again only the claims that need it, reusing the studies each one found
 * (call(index, pmids)). Returns { rows, retested, stoppedAt, error }. The result never counts
 * toward passing: claims that are retried until they match would make the score look better than it is.
 */
export async function retestAccuracy(opts) {
  const { call, sleep, onProgress = () => {}, shouldStop = () => false, rows } = opts;
  const done = [...rows];
  const todo = rows.map((r, i) => (needsRetest(r) ? i : -1)).filter((i) => i >= 0);
  const retested = [];
  for (const [n, i] of todo.entries()) {
    if (shouldStop()) return { rows: done, retested, stoppedAt: i, error: null };
    const pmids = rows[i].found ?? [];
    const got = await runOne(i, {
      call: (index) => call(index, pmids), sleep, shouldStop,
      onStart: () => onProgress({ rows: done, index: i, n, total: todo.length, waiting: null }),
      onWait: (waiting) => onProgress({ rows: done, index: i, n, total: todo.length, waiting }),
    });
    if (!got.row) return { rows: done, retested, stoppedAt: i, error: got.error };
    done[i] = { ...got.row, retest: true };
    retested.push(i);
  }
  return { rows: done, retested, stoppedAt: null, error: null };
}

/** The last finished full run, kept so it can be retested after the page is closed. */
export function saveLastRun(storage, rows, build, now = new Date()) {
  try {
    storage?.setItem(LAST_RUN_KEY, JSON.stringify({ signature: casesSignature(), rows, build, savedAt: now.toISOString() }));
  } catch {
    // Storage full or blocked: nothing to keep.
  }
}

export function loadLastRun(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(LAST_RUN_KEY) || "null");
    if (!saved || saved.signature !== casesSignature() || !Array.isArray(saved.rows) || saved.rows.length !== EVAL_CASES.length) return null;
    return saved;
  } catch {
    return null;
  }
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

/**
 * The whole result as plain text, for the "Copy results" button. score: scoreEval's answer, or null.
 * @param {{ retested: number, matching: number } | null} [practice] set for a practice retest, which never counts toward passing
 */
export function resultsText(rows, score, labels = {}, practice = null) {
  const name = (r) => (r ? labels[r] ?? r : "none");
  const out = [];
  if (practice) {
    out.push(`MedCheck accuracy test: practice retest of ${practice.retested} claims (doesn't count toward passing)`);
    out.push(`Now matching the team after the retest: ${practice.matching} of ${practice.retested}`);
  } else if (score?.complete) {
    out.push(`MedCheck accuracy test: ${score.ok ? "Passed" : "Not passed"}`);
    out.push(`Strong and Contradicts mixed up: ${score.flips}; passed the double-check: ${score.passed}; rating matched the team: ${score.matched} of ${score.passed}; tricky claims through: ${score.trickyLeaks}; estimated cost: $${score.spent.toFixed(2)}`);
  } else {
    out.push(`MedCheck accuracy test: ${rows.length} claims tested so far (not finished)`);
  }
  rows.forEach((r, i) => {
    out.push("");
    out.push(`${i + 1}. ${r.claim}${r.retest ? " (retested)" : ""}`);
    const ai = r.rating ? name(r.rating) : String(r.status ?? "").replaceAll("_", " ");
    const check = r.status === "ai_draft" ? (r.pass ? "passed the double-check" : "failed the double-check") : "";
    out.push(`   ${r.tricky ? "Tricky claim" : `Team: ${name(r.team)}`} | AI: ${ai}${r.checker_rating ? ` | Second reader alone: ${name(r.checker_rating)}` : ""}${check ? ` | ${check}` : ""}`);
    if (r.secs) out.push(`   Took ${r.secs} seconds, about $${(r.cost_usd ?? 0).toFixed(2)}`);
    if (r.short) out.push(`   Summary: ${r.short}`);
    if (r.reasons?.length) out.push(`   Why: ${r.reasons.join("; ")}`);
    if (r.trace?.length) out.push(`   How it was rated: ${r.trace.join(" / ")}`);
    if (r.sources?.length) out.push(`   Sources: ${r.sources.map((s) => s.url).join(" ")}`);
  });
  return out.join("\n");
}
