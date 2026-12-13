import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, Refused, type Draft } from "../api/_lib/agent.js";
import { verifyDraft } from "../api/_lib/verify.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const claim = "Walking after meals lowers blood sugar";
async function goodDraft(): Promise<Draft> {
  return draftClaim(claim, {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }),
    findEvidence: async () => RECORDS,
  });
}
const efetch = async (ids: string[]) => RECORDS.filter((r) => ids.includes(r.pmid));
const agree = {
  category: "general_health_claim",
  studies: SUPPORTING_NOTES,
  sentences: [0, 1, 2, 3].map((index) => ({ index, verdict: "supported", reason: "ok" })),
  problems: ["none"],
};

test("the checker passes a draft only when it agrees with everything", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const r = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: agree, check: agree }, log), efetch });
  assert.equal(r.pass, true, r.reasons.join("; "));
  // It never sees the drafter's rating or notes.
  assert.doesNotMatch(log[0].prompt, /strong|systematic_review_meta_analysis/i);
});

test("the checker blocks when its own notes give a different rating", async () => {
  const notes = SUPPORTING_NOTES.map((s) => ({ ...s, direction: "no_effect" }));
  const r = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: { ...agree, studies: notes }, check: { ...agree, studies: notes } }), efetch });
  assert.equal(r.pass, false);
  assert.ok(r.reasons.some((x) => x.includes("Ratings disagree")));
});

test("one partly supported sentence blocks it", async () => {
  const sentences = [...agree.sentences.slice(0, 2), { index: 2, verdict: "partly_supported", reason: "trials were not short" }];
  const r = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: { ...agree, sentences }, check: { ...agree, sentences } }), efetch });
  assert.equal(r.pass, false);
  assert.ok(r.reasons.some((x) => x.startsWith("Sentence 3 is partly supported")));
});

test("a skipped sentence, a found problem or a different category blocks it", async () => {
  for (const change of [
    { sentences: agree.sentences.slice(0, 2) },
    { problems: ["overstates_evidence"] },
    { category: "treatment_or_medication_claim" },
  ]) {
    const r = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: { ...agree, ...change }, check: { ...agree, ...change } }), efetch });
    assert.equal(r.pass, false, JSON.stringify(change));
  }
});

test("a study PubMed no longer has, or a changed title, blocks it before any AI call", async () => {
  let asked = false;
  const ask = (async () => { asked = true; throw new Error("should not be called"); }) as never;
  const gone = await verifyDraft(claim, await goodDraft(), { ask, efetch: async (ids) => (await efetch(ids)).slice(1) });
  assert.equal(gone.pass, false);
  const renamed = await verifyDraft(claim, await goodDraft(), { ask, efetch: async (ids) => (await efetch(ids)).map((r) => ({ ...r, title: r.title + "!" })) });
  assert.equal(renamed.pass, false);
  assert.equal(asked, false);
});

test("if the checker declines or answers nothing usable, nothing is published", async () => {
  const declined = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: new Refused("no"), check: new Refused("no") }), efetch });
  assert.equal(declined.pass, false);
  assert.match(declined.reasons[0], /declined/);
  const broken = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check_notes: new Error("No usable answer"), check: new Error("No usable answer") }), efetch });
  assert.equal(broken.pass, false);
});

test("dose claims are refused by plain code, even with a perfect draft", async () => {
  const r = await verifyDraft("Take 500 mg of vitamin C daily", await goodDraft(), { ask: fakeAsk({ check_notes: agree, check: agree }), efetch });
  assert.equal(r.pass, false);
});
