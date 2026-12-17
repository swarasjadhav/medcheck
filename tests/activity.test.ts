import { test } from "node:test";
import assert from "node:assert/strict";
import { addEvent, emptyActivity, heatmap, lastWeek, readActivity, recordActivity, streak, totals } from "../src/lib/activity.js";

const day = (s: string) => new Date(`${s}T12:00:00`);

test("reading and quiz answers add up", () => {
  let a = emptyActivity();
  a = addEvent(a, "read", { claimId: "x", now: day("2026-12-15") });
  a = addEvent(a, "read", { claimId: "x", now: day("2026-12-15") });
  a = addEvent(a, "quiz", { correct: true, now: day("2026-12-16") });
  a = addEvent(a, "quiz", { correct: false, now: day("2026-12-16") });
  const t = totals(a);
  assert.equal(t.read, 2);
  assert.equal(t.uniqueClaims, 1);
  assert.equal(t.quiz, 2);
  assert.equal(t.accuracy, 50);
});

test("streak counts days in a row and survives until you open the app today", () => {
  let a = emptyActivity();
  for (const d of ["2026-12-13", "2026-12-15", "2026-12-16"]) a = addEvent(a, "read", { now: day(d) });
  assert.equal(streak(a, day("2026-12-16")), 2);
  assert.equal(streak(a, day("2026-12-17")), 2);
  assert.equal(streak(a, day("2026-12-18")), 0);
});

test("week chart and grid line up with today", () => {
  const a = addEvent(emptyActivity(), "quiz", { now: day("2026-12-17") });
  const week = lastWeek(a, day("2026-12-17"));
  assert.equal(week.length, 7);
  assert.equal(week[6].quiz, 1);
  const grid = heatmap(a, day("2026-12-17"));
  assert.equal(grid.length, 12);
  const last = grid[11];
  assert.equal(last[4]?.day, "2026-12-17"); // a Thursday
  assert.equal(last[4]?.count, 1);
  assert.equal(last[5], null);
});

test("stored on the device, and bad data starts fresh", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as unknown as Storage;
  recordActivity("read", { claimId: "a" }, storage);
  assert.equal(readActivity(storage).claims[0], "a");
  store.set("medcheck.activity.v1", "{oops");
  assert.deepEqual(readActivity(storage), emptyActivity());
});
