import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyMyth, recordMyth } from "../src/lib/daily-myth.js";
import { relatedClaims as related } from "../src/lib/related.js";
const relatedClaims = related as (topics: unknown[], text: string, excludeId?: string | null, max?: number) => { id: string }[];
import { parseAppLink } from "../src/lib/deep-link.js";
import { LEVEL_THEMES, LEVEL_ORDER } from "../src/evidence-levels.js";
import { TOPICS } from "../src/topics-data.js";

test("the daily myth is the same all day, and only uses claims with a clear true or false answer", () => {
  const a = dailyMyth(TOPICS, "2026-12-12");
  const b = dailyMyth(TOPICS, "2026-12-12");
  assert.ok(a && b);
  assert.equal(a.topic.id, b.topic.id);
  assert.ok(["strong", "contradicts"].includes(a.topic.verdict));
  assert.equal(a.answer, a.topic.verdict === "strong");
  const days = new Set(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"].map((d) => dailyMyth(TOPICS, d)!.topic.id));
  assert.ok(days.size > 1, "it changes from day to day");
  assert.equal(dailyMyth([{ id: "x", verdict: "unclear" }] as never), null);
});

test("the myth streak counts days in a row answered right, and today's answer can't be changed", () => {
  let s = { lastDay: null, lastPick: null, streak: 0 } as ReturnType<typeof recordMyth>;
  s = recordMyth(s, "2026-12-10", true, true);
  s = recordMyth(s, "2026-12-11", true, true);
  assert.equal(s.streak, 2);
  assert.equal(recordMyth(s, "2026-12-11", false, false), s);
  assert.equal(recordMyth(s, "2026-12-13", true, true).streak, 1);   // missed a day
  assert.equal(recordMyth(s, "2026-12-12", false, false).streak, 0); // wrong answer
  assert.equal(recordMyth({ lastDay: "2026-12-31", lastPick: true, streak: 4 }, "2027-01-01", true, true).streak, 5);
});

test("related claims share words with the claim and never include the claim itself", () => {
  const t = TOPICS[0];
  const r = relatedClaims(TOPICS, t.claim, t.id, 3);
  assert.ok(r.length <= 3);
  assert.ok(!r.some((x) => x.id === t.id));
  assert.deepEqual(relatedClaims(TOPICS, "", null), []);
});

test("the chat has its own address on the web and in the phone apps", () => {
  assert.equal(parseAppLink("medcheck://ask")?.screen, "ask");
});

test("every rating has its own card colors", () => {
  const tints = new Set(LEVEL_ORDER.map((l) => (LEVEL_THEMES as Record<string, { tint: string }>)[l].tint));
  assert.equal(tints.size, LEVEL_ORDER.length);
});

test("the chat only calls a claim 'already checked' when it's really the same claim", async () => {
  const { sameClaims } = await import("../src/lib/search.js");
  const { TOPICS } = await import("../src/topics-data.js");
  const ids = (q: string) => (sameClaims(TOPICS, q) as { id: string }[]).map((t) => t.id);
  assert.deepEqual(ids("does orange juice make u orange"), []);
  assert.deepEqual(ids("Is sugar bad for kids' behavior?"), []);
  assert.deepEqual(ids("does vitamin c prevent colds"), ["vitamin-c-colds"]);
  assert.deepEqual(ids("does sugar make kids hyper"), ["sugar-hyperactivity"]);
  assert.deepEqual(ids("Does cracking your knuckles cause arthritis?"), ["knuckle-cracking-arthritis"]);
  // "the cold" and "cold weather" are the same claim.
  assert.deepEqual(ids("does cold make you sick"), ["cold-weather-catching-cold"]);
  assert.deepEqual(ids("Does cold weather make you sick?"), ["cold-weather-catching-cold"]);
  assert.deepEqual(ids("does weather make you sick"), []);
});

test("every rating has a plain verdict", async () => {
  const { EVIDENCE_LEVELS } = await import("../src/evidence-levels.js");
  const v = Object.fromEntries(Object.entries(EVIDENCE_LEVELS).map(([k, x]) => [k, (x as { verdict: string }).verdict]));
  assert.deepEqual(v, { strong: "True", limited: "Possibly true", unclear: "Unclear", contradicts: "False" });
});

test("related claims under an AI answer must share at least 2 real words with the search", () => {
  const loose = relatedClaims(TOPICS, "do green tea bags help with dark eye circles", null, 3) as { id: string }[];
  const strict = (related as (...a: unknown[]) => { id: string; claim: string }[])(TOPICS, "do green tea bags help with dark eye circles", null, 3, { strict: true });
  assert.deepEqual(strict, []);
  assert.ok(loose.length >= 0);
  const close = (related as (...a: unknown[]) => { id: string }[])(TOPICS, "does vitamin c prevent colds", null, 3, { strict: true });
  assert.ok(close.some((t) => t.id === "vitamin-c-colds"));
});
