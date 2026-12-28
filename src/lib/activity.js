// Your progress: what you've read and how you did in the quiz, kept only on this device.
// Powers the "Your progress" card in Saved (streak, this week's chart, the 12-week grid).
// Nothing here is sent anywhere.

const KEY = "medcheck.activity.v1";
const MAX_DAYS = 120; // keep about four months of days

/** "2026-12-17" in the person's own time zone. */
export function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(date, n) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + n);
  return copy;
}

export function emptyActivity() {
  return { days: {}, claims: [] };
}

export function readActivity(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed.days === "object" && Array.isArray(parsed.claims)) return parsed;
  } catch {
    // unreadable or blocked storage: start fresh
  }
  return emptyActivity();
}

function write(activity, storage) {
  try {
    storage?.setItem(KEY, JSON.stringify(activity));
  } catch {
    // storage full or blocked: progress just isn't kept
  }
}

const with1 = (list = [], id) => (id && !list.includes(id) ? [...list, id] : list);

/** Pure: returns a new activity with one event added. kind is "read" or "quiz". "Not sure" is counted
 *  apart, so being honest never lowers a score. A day also keeps which claims were read or missed. */
export function addEvent(activity, kind, { claimId = "", correct = false, unsure = false, now = new Date() } = {}) {
  const day = dayKey(now);
  const days = { ...activity.days };
  const today = { read: 0, quiz: 0, correct: 0, ...(days[day] || {}) };
  if (kind === "read") {
    today.read += 1;
    today.ids = with1(today.ids, claimId);
  }
  if (kind === "quiz") {
    if (unsure) today.unsure = (today.unsure || 0) + 1;
    else today.quiz += 1;
    if (correct) today.correct += 1;
    else today.missed = with1(today.missed, claimId);
  }
  days[day] = today;
  // Drop the oldest days so storage stays small.
  const keys = Object.keys(days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete days[old];
  // Every claim ever opened, the latest last.
  const claims = kind === "read" && claimId ? [...activity.claims.filter((id) => id !== claimId), claimId] : activity.claims;
  return { days, claims };
}

export function recordActivity(kind, details, storage = globalThis.localStorage) {
  const next = addEvent(readActivity(storage), kind, details);
  write(next, storage);
  return next;
}

const activeOn = (activity, day) => {
  const d = activity.days[day];
  return Boolean(d && (d.read || d.quiz || d.unsure));
};

/** Days in a row with something read or answered, counting back from today (or yesterday, so the streak isn't lost before you've opened the app today). */
export function streak(activity, now = new Date()) {
  let cursor = activeOn(activity, dayKey(now)) ? now : addDays(now, -1);
  let count = 0;
  while (activeOn(activity, dayKey(cursor))) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

/** The last 7 days, oldest first: [{ day, label, read, quiz }]. */
export function lastWeek(activity, now = new Date()) {
  const names = ["S", "M", "T", "W", "T", "F", "S"];
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(now, i - 6);
    const d = activity.days[dayKey(date)] || {};
    return { day: dayKey(date), label: names[date.getDay()], read: d.read || 0, quiz: d.quiz || 0 };
  });
}

/** 12 weeks as columns of 7 days (Sunday on top), for the activity grid. Days after today are null. */
export function heatmap(activity, now = new Date(), weeks = 12) {
  const start = addDays(now, -now.getDay() - (weeks - 1) * 7);
  const today = dayKey(now);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(start, w * 7 + d);
      const key = dayKey(date);
      if (key > today) return null;
      const v = activity.days[key] || {};
      return { day: key, count: (v.read || 0) + (v.quiz || 0) + (v.unsure || 0) };
    }),
  );
}

export function totals(activity) {
  let read = 0;
  let quiz = 0;
  let correct = 0;
  for (const d of Object.values(activity.days)) {
    read += d.read || 0;
    quiz += d.quiz || 0;
    correct += d.correct || 0;
  }
  return { read, quiz, correct, uniqueClaims: activity.claims.length, accuracy: quiz ? Math.round((correct / quiz) * 100) : null };
}
