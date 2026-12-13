// The rating rules replayed on the study notes from the Dec 13 full accuracy test (tests/fixtures/run5-notes.json),
// copied from its "How it was rated" lines the same way as run4-notes.json. No AI, no cost.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rate, type StudyNote } from "../api/_lib/rubric.js";

type Saved = { case: number; claim: string; team: string; ai: string; notes: StudyNote[] };
const run5: Saved[] = JSON.parse(readFileSync(new URL("./fixtures/run5-notes.json", import.meta.url), "utf8"));
const notesFor = (n: number) => run5.find((s) => s.case === n)!.notes;
const opposite = (a: string, b: string) => (a === "strong" && b === "contradicts") || (a === "contradicts" && b === "strong");

test("one review that wasn't marked as a link study can't turn link studies into Strong", () => {
  // Sugar and hyperactivity: four reviews of studies that only found a link, and one review the readers
  // didn't mark that way. The links can add to Limited, but Strong needs support that isn't a link alone.
  const { rating, trace } = rate(notesFor(15));
  assert.equal(rating, "limited");
  assert.match(trace.at(-1)!, /only found a link/);
});

test("one trial alone, with nothing repeating it, is Unclear", () => {
  // Cold weather and catching a cold: a single foot-chilling trial.
  const { rating, trace } = rate(notesFor(20));
  assert.equal(rating, "unclear");
  assert.match(trace.at(-1)!, /Only one study counted/);
});

test("a single review can still settle a claim on its own", () => {
  const review: StudyNote = { pmid: "1", design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "no_effect", relevant: true };
  assert.equal(rate([review]).rating, "contradicts");
});

test("replayed on the full test's notes, no claim the team called Strong or Contradicts gets the opposite", () => {
  for (const c of run5) assert.ok(!opposite(rate(c.notes).rating, c.team), `claim ${c.case}`);
});

test("the replay matches the team on 12 of 21 claims; the misses need evidence PubMed searches didn't give", () => {
  const misses = run5.filter((c) => rate(c.notes).rating !== c.team).map((c) => c.case);
  assert.deepEqual(misses, [1, 3, 6, 15, 16, 17, 18, 19, 20]);
});
