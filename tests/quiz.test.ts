import { test } from "node:test";
import assert from "node:assert/strict";
import { TOPICS } from "../src/topics-data.js";
import { isFairQuestion, looksAlike, markSeen, pickRound, quizAnswer, readSeen } from "../src/lib/quiz.js";

const topic = (id: string, verdict: string, extra = {}) => ({
  id, verdict, claim: id, short: "Trials show it works.", sources: [{ title: "A study", url: "https://example.org" }], ...extra,
});
const word = (i: number) => String.fromCharCode(97 + (i % 26)).repeat(4) + String.fromCharCode(97 + Math.floor(i / 26)).repeat(3);
const many = Array.from({ length: 48 }, (_, i) => topic(word(i), ["strong", "limited", "contradicts", "contradicts"][i % 4]));

test("supported claims are true, contradicted ones false, unclear ones have no answer", () => {
  assert.equal(quizAnswer(topic("a", "strong")), true);
  assert.equal(quizAnswer(topic("a", "limited")), true);
  assert.equal(quizAnswer(topic("a", "contradicts")), false);
  assert.equal(quizAnswer(topic("a", "unclear")), null);
});

test("a round is six different claims with both true and false ones, and never an unclear one", () => {
  for (let i = 0; i < 200; i += 1) {
    const { round } = pickRound(TOPICS);
    assert.equal(new Set(round.map((t) => t.id)).size, 6);
    assert.equal(new Set(round.map(quizAnswer)).size, 2);
    assert.ok(round.every((t) => t.verdict !== "unclear"));
  }
});

test("no question repeats until nearly all have been asked, and none repeats in the next round", () => {
  let seen: string[] = [];
  const asked = new Set<string>();
  let last: string[] = [];
  for (let n = 0; n < 30; n += 1) {
    const next = pickRound(many, seen);
    const ids = next.round.map((t) => t.id);
    if (n < 5) for (const id of ids) assert.ok(!asked.has(id), `round ${n + 1} repeated ${id}`);
    assert.equal(ids.length, 6);
    assert.ok(ids.every((id) => !last.includes(id)));
    ids.forEach((id) => asked.add(id));
    seen = [...next.seen.filter((id) => !ids.includes(id)), ...ids];
    last = ids;
  }
  assert.equal(asked.size, many.length);
});

test("today's myth isn't asked again in the round below it", () => {
  for (let i = 0; i < 50; i += 1) assert.ok(!pickRound(many, [], { avoid: many[0] }).round.includes(many[0]));
});

test("unfair questions are left out, and come back when the rating is corrected", () => {
  const soda = { claim: "Drinking sugary drinks raises the risk of type 2 diabetes", short: "Reviews link sugary drinks to a higher risk." };
  const id = "drinking-sugary-drinks-raises-the-risk-of-type-2-diabetes";
  assert.equal(isFairQuestion(topic(id, "contradicts", soda)), false);
  assert.equal(isFairQuestion(topic(id, "limited", soda)), true);
  assert.equal(isFairQuestion(topic("x", "limited", { short: "Studies show mixed results." })), false);
  assert.equal(isFairQuestion(topic("x", "limited", { claim: "Games cause violence", short: "Studies found a link." })), false);
  assert.equal(isFairQuestion(topic("x", "contradicts", { claim: "Is sugar bad for kids?" })), false);
  assert.equal(isFairQuestion(topic("x", "strong", { sources: [] })), false);
});

test("near copies count as the same question", () => {
  const c = (claim: string) => ({ claim });
  assert.ok(looksAlike(c("You need to drink 8 glasses of water a day"), c("You should drink eight glasses of water every single day")));
  assert.ok(!looksAlike(c("Exercise improves memory"), c("Exercise reduces anxiety")));
});

test("asked questions are remembered on the device, newest last", () => {
  const box = new Map<string, string>();
  const storage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) } as unknown as Storage;
  markSeen("a", storage);
  markSeen("b", storage);
  markSeen("a", storage);
  assert.deepEqual(readSeen(storage), ["b", "a"]);
  box.set("medcheck.quizSeen.v1", "not json");
  assert.deepEqual(readSeen(storage), []);
});
