import { test } from "node:test";
import assert from "node:assert/strict";
import { addEvent, emptyActivity, totals } from "../src/lib/activity.js";
import { topicProgress, weekSummary } from "../src/lib/learning.js";
import { recordMyth } from "../src/lib/daily-myth.js";
import { isFairQuestion } from "../src/lib/quiz.js";
import { TOPICS } from "../src/topics-data.js";

const day = (s: string) => new Date(`${s}T12:00:00`);
const T = [["nap", "Napping helps you learn"], ["teens", "Teens need more sleep"], ["bread", "Eating bread is bad"]].map(([id, claim]) => ({ id, claim, aliases: [], verdict: "strong", sources: [] }));

test("Not sure is counted, but never lowers the score", () => {
  let a = addEvent(emptyActivity(), "quiz", { claimId: "nap", correct: true, now: day("2026-12-28") });
  a = addEvent(a, "quiz", { claimId: "teens", unsure: true, now: day("2026-12-28") });
  assert.equal(totals(a).accuracy, 100);
  assert.equal(totals(a).quiz, 1);
  assert.equal(totals(a).uniqueClaims, 0, "answering a question isn't reading the claim");
});

test("opened claims are listed with the latest last, once each", () => {
  let a = emptyActivity();
  for (const id of ["nap", "teens", "nap"]) a = addEvent(a, "read", { claimId: id, now: day("2026-12-28") });
  assert.deepEqual(a.claims, ["teens", "nap"]);
});

test("the week covers 7 days, and a missed claim goes away once it's read", () => {
  let a = addEvent(emptyActivity(), "read", { claimId: "bread", now: day("2026-12-21") }); // 8th day back
  a = addEvent(a, "read", { claimId: "nap", now: day("2026-12-22") });
  a = addEvent(a, "quiz", { claimId: "teens", correct: false, now: day("2026-12-27") });
  a = addEvent(a, "quiz", { claimId: "bread", unsure: true, now: day("2026-12-28") });
  const w = weekSummary(T, a, day("2026-12-28"));
  assert.deepEqual([w.activeDays, w.claims.map((t) => t.id), w.topTopic, w.quiz, w.correct, w.unsure], [3, ["nap"], "Sleep", 1, 0, 1]);
  assert.deepEqual(w.missed.map((t) => t.id), ["teens", "bread"]);
  a = addEvent(a, "read", { claimId: "teens", now: day("2026-12-28") });
  assert.deepEqual(weekSummary(T, a, day("2026-12-28")).missed.map((t) => t.id), ["bread"]);
});

test("progress saved before this version still works", () => {
  const old = { days: { "2026-12-28": { read: 2, quiz: 1, correct: 1 } }, claims: ["nap"] };
  const w = weekSummary(T, old, day("2026-12-28"));
  assert.deepEqual([w.activeDays, w.claims.length, w.quiz], [1, 0, 1]);
  const next = addEvent(old, "read", { claimId: "teens", now: day("2026-12-28") });
  assert.deepEqual(next.days["2026-12-28"].ids, ["teens"]);
  const sleep = topicProgress(T, next)[0];
  assert.deepEqual([sleep.id, sleep.done, sleep.total, sleep.next], ["sleep", 2, 2, null]);
});

test("Not sure on the daily myth keeps the streak where it was", () => {
  const r = recordMyth({ lastDay: "2026-12-27", lastPick: true, streak: 4 }, "2026-12-28", null, false);
  assert.deepEqual([r.streak, r.lastCorrect, r.lastPick], [4, false, null]);
  assert.equal(recordMyth(r, "2026-12-29", true, true).streak, 5);
});

test("claims under review are never a Myth or Fact question", () => {
  const fair = TOPICS.find(isFairQuestion);
  assert.ok(fair);
  assert.equal(isFairQuestion({ ...fair, checkedBy: "ai_checker" } as never), false);
});
