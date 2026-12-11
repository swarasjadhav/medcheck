import assert from "node:assert/strict";
import { test } from "node:test";
import { gate, normalizeClaim } from "../api/_lib/safety.js";
import { rate, type StudyNote } from "../api/_lib/rubric.js";

test("gate sends emergencies to crisis lines before any AI", () => {
  for (const c of ["I want to die", "my friend overdosed", "I swallowed bleach", "I have chest pain"]) {
    const g = gate(c);
    assert.equal(g.ok, false, c);
    if (!g.ok) { assert.equal(g.kind, "emergency"); assert.match(g.message, /911/); assert.match(g.message, /988/); }
  }
});

test("gate refuses dose questions", () => {
  for (const c of ["How much melatonin should I take", "Is 500 mg of vitamin C a day good", "what dosage of ibuprofen"]) {
    const g = gate(c);
    assert.equal(g.ok, false, c);
    if (!g.ok) assert.equal(g.kind, "dosing");
  }
});

test("gate cleans links and hidden characters, and limits length", () => {
  const g = gate("Coffee​ stunts growth https://evil.example/x");
  assert.equal(g.ok, true);
  if (g.ok) assert.equal(g.text, "Coffee stunts growth");
  assert.equal(gate("x".repeat(201)).ok, false);
  assert.equal(gate("   ").ok, false);
});

test("normalizeClaim makes the cache key", () => {
  assert.equal(normalizeClaim("Coffee  STUNTS growth!"), "coffee stunts growth");
});

const n = (pmid: string, design: StudyNote["design"], direction: StudyNote["direction"], size: number | null = 200): StudyNote =>
  ({ pmid, design, humans: true, sample_size: size, direction, relevant: true });

test("rubric: consistent support including a review is Strong", () => {
  assert.equal(rate([n("1", "systematic_review_meta_analysis", "supports"), n("2", "rct", "supports")]).rating, "strong");
});
test("rubric: too little good evidence is Unclear", () => {
  assert.equal(rate([n("1", "cohort", "supports"), n("2", "case_report", "supports")]).rating, "unclear");
});
test("rubric: good evidence against is Contradicts", () => {
  assert.equal(rate([n("1", "systematic_review_meta_analysis", "no_effect"), n("2", "rct", "contradicts")]).rating, "contradicts");
});
test("rubric: support without a review is Limited", () => {
  assert.equal(rate([n("1", "rct", "supports"), n("2", "rct", "supports", 50)]).rating, "limited");
});
test("rubric ignores animal studies and irrelevant ones", () => {
  const notes = [n("1", "animal_or_lab", "supports"), { ...n("2", "systematic_review_meta_analysis", "supports"), relevant: false }];
  assert.equal(rate(notes).rating, "unclear");
});
