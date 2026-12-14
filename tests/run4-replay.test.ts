// The rating rules replayed on the study notes from the Dec 13 practice retest (tests/fixtures/run4-notes.json),
// copied from its "How it was rated" lines the same way as run3-notes.json. No AI, no cost.
// Also tests the rules for putting two readers' notes together.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyPubMedFacts } from "../api/_lib/agent.js";
import { designFromPubMed } from "../api/_lib/pubmed.js";
import { combineNotes, opposite, rate, settle, type StudyNote } from "../api/_lib/rubric.js";
import { RECORDS } from "./helpers.js";

type Saved = { case: number; team: string; notes: StudyNote[] };
const load = (f: string): Saved[] => JSON.parse(readFileSync(new URL(`./fixtures/${f}-notes.json`, import.meta.url), "utf8"));
const run3 = load("run3"), run4 = load("run4");
const notesFor = (n: number) => run4.find((s) => s.case === n)!.notes;
const ratingOf = (n: number) => rate(notesFor(n)).rating;
const note = (o: Partial<StudyNote>): StudyNote => ({ pmid: "1", design: "rct", humans: true, sample_size: 200, direction: "supports", relevant: true, small_effect: false, link_only: false, ...o });

test("on the practice retest notes, these claims match the team", () => {
  for (const n of [1, 2, 4, 7, 9, 10, 11, 12, 13, 14, 17, 18]) {
    assert.equal(ratingOf(n), run4.find((s) => s.case === n)!.team, `claim ${n}`);
  }
});

test("one mixed trial can't outweigh a guideline and a review that both found a claim false", () => {
  // Antibiotics for colds: a guideline, a review and a health site against, one trial with a small mixed result.
  assert.equal(ratingOf(14), "contradicts");
});

test("Limited needs a review, guideline or large trial for the claim; small trials alone are Unclear", () => {
  // 8 glasses of water and mouth taping: only small trials leaned for them.
  assert.equal(ratingOf(7), "unclear");
  assert.equal(ratingOf(10), "unclear");
  assert.match(rate(notesFor(10)).trace.at(-1)!, /no review, guideline or large trial supports it/);
});

test("for a claim about cause, studies that only found a link don't count as support", () => {
  // Sugar and hyperactivity, cold weather and colds: the studies for them only found links.
  for (const n of [15, 20]) {
    const { rating, trace } = rate(notesFor(n));
    assert.equal(rating, "unclear", `claim ${n}`);
    assert.match(trace.join(" "), /a link alone isn't counted as support|only found a link/);
  }
});

test("when only case reports or narrative reviews are about the claim, the rating is Unclear, not no evidence", () => {
  // Detox teas: the only studies found were case reports and a narrative review.
  const { rating, trace } = rate(notesFor(9));
  assert.equal(rating, "unclear");
  assert.match(trace.at(-1)!, /Only studies whose design isn't counted/);
  assert.ok(trace.some((l) => l.includes("29204300")), "the studies that weren't counted are still listed");
});

test("a study of a narrower group than the claim counts as a result only in some people", () => {
  const s = settle(note({ narrower_group: true }));
  assert.equal(s.direction, "mixed");
  assert.equal(s.small_effect, true);
  // A study that found no effect in the narrower group is left as it is.
  assert.equal(settle(note({ narrower_group: true, direction: "no_effect" })).direction, "no_effect");
  // A trial can't be link only.
  assert.equal(settle(note({ link_only: true })).link_only, false);
});

test("the design comes from PubMed's own record when PubMed lists one", () => {
  assert.equal(designFromPubMed(["Journal Article", "Meta-Analysis"]), "systematic_review_meta_analysis");
  assert.equal(designFromPubMed(["Practice Guideline"]), "guideline");
  assert.equal(designFromPubMed(["Randomized Controlled Trial"]), "rct");
  assert.equal(designFromPubMed(["Journal Article"]), null);
  const records = [{ ...RECORDS[0], publicationTypes: ["Meta-Analysis"] }, { ...RECORDS[1], publicationTypes: ["Journal Article"] }];
  const out = applyPubMedFacts([
    note({ pmid: `PMID ${records[0].pmid}`, design: "cohort" }),
    note({ pmid: records[0].pmid, design: "rct" }),           // the same study twice: kept once
    note({ pmid: records[1].pmid, design: "cohort" }),        // PubMed lists no design: the reader's stays
    note({ pmid: "99999999" }),                                // not one of the studies found: dropped
  ], records);
  assert.deepEqual(out.map((s) => [s.pmid, s.design]), [[records[0].pmid, "systematic_review_meta_analysis"], [records[1].pmid, "cohort"]]);
});

test("two readers' notes count only as far as both agree", () => {
  const [c] = combineNotes([note({ design: "systematic_review_meta_analysis", sample_size: 300 })], [note({ design: "rct", sample_size: 120, small_effect: true })]);
  assert.equal(c.design, "rct");            // the lower design
  assert.equal(c.sample_size, 120);         // the smaller sample
  assert.equal(c.small_effect, true);       // small if either says so
  const dir = (a: StudyNote["direction"], b: StudyNote["direction"]) => combineNotes([note({ direction: a })], [note({ direction: b })])[0].direction;
  assert.equal(dir("supports", "supports"), "supports");
  assert.equal(dir("supports", "mixed"), "mixed");
  assert.equal(dir("no_effect", "contradicts"), "no_effect");
  assert.equal(dir("mixed", "no_effect"), "mixed");
  assert.equal(dir("supports", "contradicts"), "unclear"); // a real disagreement counts neither way
  // A study is looked at if either reader says it is about the claim, as in screening for a review.
  assert.equal(combineNotes([note({ relevant: false })], [note({})])[0].relevant, true);
  // It has to be about people for both, and a study only one reader noted isn't counted.
  assert.equal(combineNotes([note({ humans: false })], [note({})])[0].humans, false);
  assert.equal(combineNotes([note({ pmid: "2" })], [note({})]).length, 0);
});

test("Strong from one reader and Contradicts from the other means they read the claim in opposite ways", () => {
  assert.equal(opposite("strong", "contradicts"), true);
  assert.equal(opposite("contradicts", "strong"), true);
  assert.equal(opposite("strong", "limited"), false);
  assert.equal(opposite("unclear", "contradicts"), false);
});

test("two readers on the saved notes: no opposite readings, and a reader's harsher reading is held back", () => {
  // The two saved runs stand in for the two readers. Intermittent fasting: one run's notes give
  // Contradicts and the other's Unclear; together they give Unclear, the team's rating.
  let matched = 0;
  for (const b of run4) {
    const a = run3.find((x) => x.case === b.case);
    if (!a) continue;
    assert.equal(opposite(rate(a.notes).rating, rate(b.notes).rating), false, `claim ${b.case}`);
    if (rate(combineNotes(b.notes, a.notes)).rating === b.team) matched++;
  }
  assert.equal(rate(notesFor(8)).rating, "contradicts");
  assert.equal(rate(combineNotes(notesFor(8), run3.find((x) => x.case === 8)!.notes)).rating, "unclear");
  assert.equal(matched, 14);
});
