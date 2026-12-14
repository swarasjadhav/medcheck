// The rating rules replayed on saved study notes: the notes from the Dec 13 full accuracy run,
// copied from its "How it was rated" lines (tests/fixtures/run3-notes.json). No AI, no cost.
// Sample sizes aren't in those lines, so a trial with weight 3 is saved as 100 people and one
// with weight 2 as 50, which gives the same weights.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { draftClaim, NOTE_RULES, SORT_GROUPS } from "../api/_lib/agent.js";
import { rate, type StudyNote } from "../api/_lib/rubric.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS } from "./helpers.js";

type Saved = { case: number; team: string; notes: StudyNote[] };
const saved: Saved[] = JSON.parse(readFileSync(new URL("./fixtures/run3-notes.json", import.meta.url), "utf8"));
const notesFor = (n: number) => saved.find((s) => s.case === n)!.notes;
const ratingOf = (n: number) => rate(notesFor(n)).rating;

test("ratings that matched the team on Dec 13 still match on the same notes", () => {
  for (const n of [1, 2, 4, 8, 11, 12, 13, 14, 17, 18]) {
    assert.equal(ratingOf(n), saved.find((s) => s.case === n)!.team, `claim ${n}`);
  }
});

test("one good review that found no effect only in some people isn't enough for Contradicts", () => {
  // 8 glasses of water and detox teas: the team says Unclear. Each had one review marked no effect or
  // contradicts with a small effect or only some people.
  assert.equal(ratingOf(7), "unclear");
  assert.equal(ratingOf(9), "unclear");
});

test("a good review finding an effect in some people means the good studies don't agree a claim is false", () => {
  // Vitamin C: two reviews found no effect, the Cochrane review found an effect in some people.
  assert.notEqual(ratingOf(3), "contradicts");
});

test("studies that only found a link can't make a claim Strong", () => {
  // Sugar and hyperactivity: three reviews of sugary drinks and ADHD, which only found links.
  assert.equal(ratingOf(15), "strong", "as noted on Dec 13, without link_only");
  const linkOnly = notesFor(15).map((s) => ({ ...s, link_only: true }));
  const { rating, trace } = rate(linkOnly);
  // A link alone can't show cause, so for a claim about cause it isn't counted as support at all.
  assert.equal(rating, "unclear");
  assert.match(trace.at(-1)!, /only found a link/);
  // For a claim that only says two things are linked, the same studies do count.
  assert.equal(rate(linkOnly, { linkClaim: true }).rating, "strong");
  // Exercise and depression has reviews of trials, so it stays Strong even if some reviews were link only.
  const ex = notesFor(1).map((s, i) => (i < 2 ? { ...s, link_only: true } : s));
  assert.equal(rate(ex).rating, "strong");
});

test("the note rules ask for link_only and treat a claim with no group as about people in general", () => {
  assert.match(NOTE_RULES, /link_only: true if the study only watched people/);
  assert.match(NOTE_RULES, /names no group of people is about people in general/);
  assert.match(SORT_GROUPS, /energy drinks\)?, supplements and habits stay general_health_claim/);
});

test("when every study found only a link, the drafter searches once more for trials", async () => {
  // Reviews of observational studies (PubMed lists them as meta-analyses, not trials).
  const reviews = RECORDS.map((r) => ({ ...r, publicationTypes: ["Meta-Analysis"] }));
  const linkNotes = reviews.map((r) => ({ pmid: r.pmid, design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "supports", relevant: true, small_effect: false, link_only: true }));
  const log: { step: string; prompt: string; system: string }[] = [];
  let searches = 0;
  const wide: boolean[] = [];
  await draftClaim("Sugar causes hyperactivity in children", {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["sugar"], outcome: ["hyperactivity"] }, notes: { studies: linkNotes }, summary: GOOD_SUMMARY }, log),
    findEvidence: async (_t, _o, o) => { searches++; wide.push(Boolean(o?.subjectHeadings)); return reviews; },
  });
  assert.equal(searches, 2);
  // The second search also matches PubMed's subject headings, where older trials are often filed.
  assert.deepEqual(wide, [false, true]);
  // The summary is told which studies only found a link, so it says "linked with", not "causes".
  const summaryPrompt = log.find((l) => l.step === "summary")!.prompt;
  assert.match(summaryPrompt, /never that one thing causes/);
  assert.match(summaryPrompt, new RegExp(`only found a link: PMID ${reviews[0].pmid}`));
  assert.ok(log.some((l) => l.step === "words" && /only found a link|watched people for a link/.test(l.prompt)));
  // A practice retest with fixed studies doesn't search again.
  searches = 0;
  await draftClaim("Sugar causes hyperactivity in children", {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["sugar"], outcome: ["hyperactivity"] }, notes: { studies: linkNotes }, summary: GOOD_SUMMARY }),
    findEvidence: async () => { searches++; return reviews; }, noExtraSearch: true,
  });
  assert.equal(searches, 1);
});

test("a Limited summary that says nothing backs the claim is rewritten, not published or thrown away", async () => {
  const notes = [
    { pmid: "11111111", design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "unclear", relevant: false, small_effect: false, link_only: false },
    { pmid: "22222222", design: "rct", humans: true, sample_size: 200, direction: "supports", relevant: true, small_effect: false, link_only: false },
    { pmid: "33333333", design: "rct", humans: true, sample_size: 50, direction: "supports", relevant: true, small_effect: false, link_only: false },
  ];
  const line = (text: string) => ({ text, pmids: ["22222222"], sites: [] });
  const wrong = { short: "Studies do not support the claim.", sentences: [line("Two trials found a benefit.")], limitations: [] };
  const right = { short: "Two trials found a benefit, and one of them was large.", sentences: [line("Two trials found a benefit.")], limitations: [] };
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: notes }, summary: [wrong, right] }, log),
    findEvidence: async () => RECORDS,
  });
  assert.equal(d.rating, "limited");
  assert.equal(d.status, "ai_draft");
  assert.equal(d.short, right.short);
  const second = log.filter((l) => l.step === "summary")[1];
  assert.match(second.prompt, /Say what support was found/);
});
