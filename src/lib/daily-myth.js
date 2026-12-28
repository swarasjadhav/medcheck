// The daily myth quiz: one true-or-false question a day, from claims the team or the checker
// approved. Only claims with a clear answer are used: "Strong evidence" counts as true and
// "Contradicts claim" counts as false. The same claim shows all day for everyone, and the
// streak is kept on this device only.
const KEY = "medcheck.dailyMyth.v1";

export function localDay(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

export function dailyMyth(topics, day = localDay()) {
  const pool = (topics || [])
    .filter((t) => t.verdict === "strong" || t.verdict === "contradicts")
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pool.length) return null;
  const topic = pool[hash(day) % pool.length];
  return { day, topic, answer: topic.verdict === "strong" };
}

function previousDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d - 1));
}

export function loadMythState(storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage?.getItem(KEY) || "null") || { lastDay: null, lastPick: null, streak: 0 };
  } catch {
    return { lastDay: null, lastPick: null, streak: 0 };
  }
}

/** Records today's answer once. The streak counts days in a row answered correctly. "Not sure" (null)
 *  doesn't add to it, and doesn't end it. */
export function recordMyth(state, day, pick, correct) {
  if (state.lastDay === day) return state;
  const kept = state.lastDay === previousDay(day) ? state.streak : 0;
  const streak = pick === null ? kept : correct ? (state.lastDay === previousDay(day) && state.streak > 0 ? state.streak + 1 : 1) : 0;
  return { lastDay: day, lastPick: pick, lastCorrect: correct, streak };
}

export function saveMythState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage full or blocked: the quiz still works, just without a streak
  }
}
