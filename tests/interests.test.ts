import { test } from "node:test";
import assert from "node:assert/strict";
import { INTERESTS, matchesInterests, orderFeed, readInterests, saveInterests } from "../src/lib/interests.js";
import { CATEGORIES } from "../src/lib/categories.js";
import { TOPICS } from "../src/topics-data.js";

const claim = (id: string, text: string, checkedBy = "team", verdict = "strong") => ({ id, claim: text, aliases: [], verdict, checkedBy, sources: [] });
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as unknown as Storage; };

test("every topic belongs to an interest, and every interest names real topics", () => {
  const ids = new Set(CATEGORIES.map((c: { id: string }) => c.id));
  const covered = new Set(INTERESTS.flatMap((i) => i.topics ?? []));
  for (const t of covered) assert.ok(ids.has(t), t);
  for (const id of ids) assert.ok(covered.has(id), `${id} has no interest`);
});

test("interests are kept on the device, and junk in storage is ignored", () => {
  const s = store();
  assert.deepEqual(readInterests(s), []);
  saveInterests(["sleep", "nope", "nutrition"], s);
  assert.deepEqual(readInterests(s), ["nutrition", "sleep"]);
  s.setItem("medcheck.interests.v1", "{broken");
  assert.deepEqual(readInterests(s), []);
});

test("Common health myths means the claims rated Contradicts", () => {
  assert.ok(matchesInterests(claim("a", "Sugar makes kids hyper", "team", "contradicts"), ["myths"]));
  assert.ok(!matchesInterests(claim("b", "Sugar harms teeth"), ["myths"]));
});

const FOUR = [
  claim("ai-sleep", "Napping improves sleep", "ai_checker"), claim("ai-food", "Eating bread is bad", "ai_checker"),
  claim("team-food", "Eating fruit is good"), claim("team-sleep", "Teens need more sleep"),
];

test("the Feed puts reviewed claims first, even over an interest match still under review", () => {
  const ids = orderFeed(FOUR, { interests: ["sleep"], day: "2026-12-28" }).map((t) => t.id);
  assert.deepEqual(ids, ["team-sleep", "team-food", "ai-sleep", "ai-food"]);
});

test("claims already read move back, but stay ahead of the ones under review", () => {
  const ids = orderFeed(FOUR, { interests: ["sleep"], read: ["team-sleep"], day: "2026-12-28" }).map((t) => t.id);
  assert.deepEqual(ids, ["team-food", "team-sleep", "ai-sleep", "ai-food"]);
});

test("the Feed keeps every claim once, stays put all day, and changes the next day", () => {
  const order = (day: string) => orderFeed(TOPICS, { day }).map((t) => t.id);
  assert.deepEqual([...order("2026-12-28")].sort(), TOPICS.map((t: { id: string }) => t.id).sort());
  assert.deepEqual(order("2026-12-28"), order("2026-12-28"));
  assert.notDeepEqual(order("2026-12-28"), order("2026-12-29"));
});
