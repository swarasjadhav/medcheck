import assert from "node:assert/strict";
import { test } from "node:test";
import { pickFact, smallTalk as reply } from "../src/lib/small-talk.js";

// The library is plain JS; the tests read its replies loosely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smallTalk = reply as unknown as (raw: string, options?: Record<string, unknown>) => any;

const TOPICS = [
  { id: "knuckles", claim: "Cracking your knuckles causes arthritis", verdict: "contradicts", short: "Studies found no link." },
  { id: "exercise", claim: "Exercise helps mood", verdict: "strong", short: "Many trials agree." },
  { id: "blue-light", claim: "Blue light ruins sleep", verdict: "unclear", short: "Mixed results." },
];
const noon = new Date(2026, 11, 13, 13, 0);
const first = () => 0;

test("greetings get a warm reply and an offer, with no claim check", () => {
  for (const hi of ["hi", "Hi!", "hello there", "hey medcheck", "good morning", "yo", "what's up?", "Hiii", "hey whats up", "hello hi"]) {
    const r = smallTalk(hi, { now: noon });
    assert.equal(r?.kind, "chat", hi);
    assert.match(r!.text, /MedCheck/);
    assert.deepEqual(r!.offers.map((o: { action: string }) => o.action), ["fact", "check"]);
  }
  assert.match(smallTalk("hi how are you", { now: noon })!.text, /^Good afternoon! I'm doing great/);
});

test("a fact is always a team-checked claim with a clear verdict, and doesn't repeat", () => {
  const a = smallTalk("tell me a fact", { topics: TOPICS, rand: first });
  assert.equal(a?.kind, "fact");
  assert.ok(["knuckles", "exercise"].includes(a!.topic.id));
  const b = smallTalk("another one", { topics: TOPICS, seen: [a!.topic.id], rand: first });
  assert.notEqual(b!.topic.id, a!.topic.id);
  assert.equal((pickFact as unknown as (t: unknown[]) => unknown)([{ id: "x", verdict: "unclear" }]), null);
  assert.equal(smallTalk("fact please", { topics: [] })!.kind, "chat");
});

test("yes means a fact only after one was offered", () => {
  assert.equal(smallTalk("yes", { topics: TOPICS, lastOffered: true })!.kind, "fact");
  assert.equal(smallTalk("sure", { topics: TOPICS, lastOffered: false })!.kind, "chat");
});

test("health claims and questions still go to the normal check", () => {
  for (const q of ["Does sugar make kids hyperactive?", "Is coffee bad for you", "vitamin c cures colds", "I have a headache what should I take"]) {
    assert.equal(smallTalk(q), null, q);
  }
});

test("a greeting in front of a question greets back and keeps the question", () => {
  const r = smallTalk("Hi, does coffee stunt your growth?", { now: noon });
  assert.equal(r?.kind, "greet_then");
  assert.equal(r!.rest, "does coffee stunt your growth?");
  assert.equal(smallTalk("hi there medcheck")?.kind, "chat");
});

test("crisis words get the emergency numbers before anything else", () => {
  for (const q of ["hi i want to die", "I've been thinking about suicide", "I'm hurting myself"]) {
    const r = smallTalk(q);
    assert.equal(r?.kind, "crisis", q);
    assert.match(r!.text, /988/);
    assert.match(r!.text, /911/);
  }
});

test("a medical emergency gets 911 in the app, before any sign-in prompt", () => {
  for (const q of ["I have chest pain", "my chest hurts", "I took too many pills", "I can’t breathe", "I cannot breathe", "I think I'm having a heart attack"]) {
    const r = smallTalk(q);
    assert.equal(r?.kind, "crisis", q);
    assert.match(r!.text, /911/);
  }
  for (const q of ["does aspirin prevent heart attacks", "can too many vitamins hurt you", "exercise lowers the risk of stroke"]) {
    assert.equal(smallTalk(q), null, q);
  }
});

test("feeling down gets a kind reply, never a rating", () => {
  const r = smallTalk("I'm so stressed");
  assert.equal(r?.kind, "chat");
  assert.match(r!.text, /988/);
  assert.equal(r!.offers.length, 0);
});

test("punctuation, one letter or one word isn't sent to the AI or the team", async () => {
  const { looksLikeClaim } = (await import("../src/lib/small-talk.js")) as { looksLikeClaim: (s: string) => boolean };
  const { gate } = await import("../api/_lib/safety.js");
  for (const s of ["?", "??", "k", "...", "vaccines", "asdfgh", "a b", "😀 ?"]) {
    assert.equal(looksLikeClaim(s), false, s);
    const g = gate(s);
    assert.equal(g.ok, false, s);
    if (!g.ok) assert.equal(g.kind, "not_a_claim", s);
  }
  for (const s of ["does cold make you sick", "Vaccines cause autism", "Coffee stunts growth", "sugar hyper?"]) {
    assert.equal(looksLikeClaim(s), true, s);
    assert.equal(gate(s).ok, true, s);
  }
});
