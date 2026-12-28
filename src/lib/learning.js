// What someone has learned so far, for Saved > Progress: how much of each topic they've read, and a summary
// of the last 7 days. Worked out on the device from activity.js. Nothing is sent anywhere.
import { dayKey } from "./activity.js";
import { groupByCategory } from "./categories.js";

/** Each topic with how many of its claims were opened, the furthest along first. `next` is one not opened yet. */
export function topicProgress(topics, activity) {
  const read = new Set(activity.claims);
  return groupByCategory(topics).map((g) => {
    const done = g.claims.filter((t) => read.has(t.id)).length;
    return { id: g.id, label: g.label, done, total: g.claims.length, share: done / g.claims.length, next: g.claims.find((t) => !read.has(t.id)) ?? null };
  }).sort((a, b) => b.share - a.share || b.done - a.done);
}

/** The last 7 days, today included. `missed`: claims answered wrong or "Not sure" and not opened since. */
export function weekSummary(topics, activity, now = new Date()) {
  // Oldest day first, so the latest missed claims are last.
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - 6 + i); return activity.days[dayKey(d)]; }).filter(Boolean);
  const byId = new Map(topics.map((t) => [t.id, t]));
  const claims = [...new Set(days.flatMap((d) => d.ids ?? []))].map((id) => byId.get(id)).filter(Boolean);
  const sum = (k) => days.reduce((n, d) => n + (d[k] || 0), 0);
  const counts = groupByCategory(claims).map((g) => ({ label: g.label, count: g.claims.length })).sort((a, b) => b.count - a.count);
  const missed = [...new Set(days.flatMap((d) => d.missed ?? []))].filter((id) => !claims.some((t) => t.id === id)).map((id) => byId.get(id)).filter(Boolean);
  return { activeDays: days.filter((d) => d.read || d.quiz || d.unsure).length, claims, topTopic: counts[0]?.label ?? null, quiz: sum("quiz"), correct: sum("correct"), unsure: sum("unsure"), missed };
}
