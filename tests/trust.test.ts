import assert from "node:assert/strict";
import { test } from "node:test";
import { breakdown, isDueForReview, describeCorrection, allCorrections, rowToCorrection } from "../src/lib/evidence-breakdown.js";
import { findingFromNote, type StudyNote } from "../api/_lib/rubric.js";
import { TOPICS } from "../src/topics-data.js";

const src = (finding?: string, extra: Record<string, unknown> = {}) => ({ title: "A study", url: "https://x.org", finding, ...extra });

test("sources nobody has sorted stay one plain list, with no summary that implies agreement", () => {
  const b = breakdown([src(), src()]);
  assert.equal(b.tagged, 0);
  assert.equal(b.summary, null);
  assert.equal(b.hasConflict, false);
  assert.equal(b.untagged.length, 2);
});

test("sorted sources are grouped and counted, and studies pointing both ways are flagged as a conflict", () => {
  const b = breakdown([src("supports"), src("against"), src("supports"), src()]);
  assert.equal(b.groups.supports.length, 2);
  assert.equal(b.groups.against.length, 1);
  assert.equal(b.summary, "4 sources: 2 toward, 1 against, 1 not sorted yet.");
  assert.equal(b.hasConflict, true);
  assert.equal(breakdown([src("supports"), src("mixed")]).hasConflict, false);
  assert.equal(breakdown([src("made-up")]).tagged, 0, "an unknown finding is never shown");
});

test("a page resting on one source says so, and tells a review apart from a single study", () => {
  assert.match(breakdown([src(undefined, { title: "Vitamin C for preventing colds", publisher: "Cochrane" , type: "Systematic review" })]).note!, /one review/);
  assert.match(breakdown([src(undefined, { title: "Vitamin C for preventing and treating the common cold", publisher: "Cochrane Database of Systematic Reviews" })]).note!, /one review/);
  assert.match(breakdown([src(undefined, { title: "Outdoor time and myopia in children" })]).note!, /single source/);
  assert.equal(breakdown([src(), src()]).note, null);
});

test("a claim is due for another look after a year, and claims with no date are left alone", () => {
  const today = new Date("2026-12-14T12:00:00Z");
  assert.equal(isDueForReview("2025-12-01", today), true);
  assert.equal(isDueForReview("2026-06-01", today), false);
  assert.equal(isDueForReview(undefined, today), false);
  assert.equal(isDueForReview("not a date", today), false);
});

test("corrections name both ratings, and the public list is newest first", () => {
  assert.equal(describeCorrection({ oldVerdict: "limited", newVerdict: "contradicts", note: "New reviews." }),
    "Rating changed from Limited evidence to Contradicts claim. New reviews.");
  assert.equal(describeCorrection({ note: "Fixed a link." }), "Fixed a link.");
  assert.equal(describeCorrection({}), "We updated this page.");
  const topics = [
    { id: "a", claim: "A", corrections: [{ changedOn: "2026-01-02", note: "old" }] },
    { id: "b", claim: "B", corrections: [{ changedOn: "2026-12-01", note: "new" }] },
    { id: "c", claim: "C" },
  ];
  assert.deepEqual(allCorrections(topics as never).map((c: { topic: { id: string } }) => c.topic.id), ["b", "a"]);
});

test("a correction row from the database gets the screen's shape", () => {
  assert.deepEqual(rowToCorrection({ changed_on: "2026-01-01" }), { changedOn: "2026-01-01", oldVerdict: null, newVerdict: null, note: null });
  assert.deepEqual(rowToCorrection({ changed_on: "2026-12-01", old_verdict: "limited", new_verdict: "unclear", note: "x" }),
    { changedOn: "2026-12-01", oldVerdict: "limited", newVerdict: "unclear", note: "x" });
});

test("the AI drafter's study notes become findings only when the study is about the claim", () => {
  const note = (over: Partial<StudyNote>): StudyNote => ({ pmid: "1", design: "rct", humans: true, sample_size: 100, direction: "supports", relevant: true, ...over });
  assert.equal(findingFromNote(note({})), "supports");
  assert.equal(findingFromNote(note({ narrower_group: true })), "mixed");
  assert.equal(findingFromNote(note({ direction: "no_effect" })), "against");
  assert.equal(findingFromNote(note({ direction: "contradicts" })), "against");
  assert.equal(findingFromNote(note({ direction: "unclear" })), "mixed");
  assert.equal(findingFromNote(note({ relevant: false })), null);
  assert.equal(findingFromNote(note({ humans: false })), null);
  assert.equal(findingFromNote(undefined), null);
});

test("every built-in correction is a real change with a date, and built-in findings use the three values", () => {
  for (const t of TOPICS as { id: string; verdict: string; corrections?: { changedOn: string; newVerdict?: string }[]; sources: { finding?: string }[] }[]) {
    for (const c of t.corrections || []) {
      assert.match(c.changedOn, /^\d{4}-\d{2}-\d{2}$/, t.id);
    }
    if (t.corrections?.[0]?.newVerdict) assert.equal(t.corrections[0].newVerdict, t.verdict, `${t.id}: newest correction matches the rating`);
    for (const s of t.sources) assert.ok(s.finding === undefined || ["supports", "against", "mixed"].includes(s.finding), t.id);
  }
});
