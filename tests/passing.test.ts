// Getting more good claims through the double-check without letting mistakes through: better
// searches, skipping thin claims, false alarms, one try at fixing wording, and picking claims that
// are well studied. No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, type Draft } from "../api/_lib/agent.js";
import { pickWellStudied } from "../api/_lib/autodraft.js";
import { claimIdeas, countGoodStudies, ideasTerm } from "../api/_lib/concepts.js";
import { CUT_OFF, sumRows, THIN } from "../api/_lib/draftjob.js";
import { FILTERS, type PubMedRecord } from "../api/_lib/pubmed.js";
import { applyFixes, checkAndFix } from "../api/_lib/repair.js";
import { enoughToRate, rate, type StudyNote } from "../api/_lib/rubric.js";
import { mentionsAmount } from "../api/_lib/safety.js";
import { CheckSentencesSchema, judge, verifyDraft } from "../api/_lib/verify.js";
import { saysUnclear } from "../src/lib/rating-check.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const claim = "Walking after meals lowers blood sugar";
const goodDraft = (): Promise<Draft> => draftClaim(claim, {
  ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }),
  findEvidence: async () => RECORDS,
});
const efetch = async (ids: string[]) => RECORDS.filter((r) => ids.includes(r.pmid));
const ok = [0, 1, 2, 3].map((index) => ({ index, verdict: "supported", reason: "ok" }));
const allGood = { reads_as: "claim_holds", sentences: ok, problems: [] };
const bad = (index: number, verdict = "not_supported") => ({ reads_as: "claim_holds", sentences: ok.map((s) => (s.index === index ? { index, verdict, reason: "Not in the study" } : s)), problems: [] });

// ---- Better studies ----

test("a claim's ideas are searched under the names papers use", () => {
  const ideas = claimIdeas("Strength training is safe for teenagers");
  assert.deepEqual(ideas.map((i) => i[0]), ["strength training", "safe", "adolescents"]);
  const term = ideasTerm(ideas, FILTERS.reviews);
  assert.match(term, /"strength training"\[tiab\] OR "resistance training"\[tiab\]/);
  assert.match(term, /"safety"\[tiab\]/);
  // Words about how a claim is phrased aren't searched for.
  assert.deepEqual(claimIdeas("Drinking pickle juice stops muscle cramps instantly").map((i) => i[0]), ["pickle juice", "muscle cramps"]);
  assert.equal(claimIdeas("Energy drinks are bad for you").length, 2);
});

const note = (over: Partial<StudyNote>): StudyNote => ({ pmid: "1", design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "mixed", relevant: true, ...over });

test("an Unclear rating is worth drafting only when good studies tested the claim", () => {
  assert.equal(enoughToRate([note({ direction: "unclear" }), note({ pmid: "2", direction: "unclear" })], "unclear"), false);
  assert.equal(enoughToRate([note({})], "unclear"), false);
  assert.equal(enoughToRate([note({ design: "rct", sample_size: 20 }), note({ pmid: "2", design: "rct", sample_size: 30 })], "unclear"), false);
  assert.equal(enoughToRate([note({}), note({ pmid: "2", direction: "no_effect" })], "unclear"), true);
  assert.equal(enoughToRate([note({})], "contradicts"), true);
});

test("the nightly job skips a thin claim before writing; a person's search still gets an answer", async () => {
  const thin = SUPPORTING_NOTES.map((n) => ({ ...n, direction: "unclear" }));
  const summary = { ...GOOD_SUMMARY, short: "It is unclear if walking helps." };
  const run = (skipThin: boolean, log: { step: string; prompt: string; system: string }[]) => draftClaim(claim, {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, notes: { studies: thin }, summary }, log),
    findDirect: async () => RECORDS, codeSearchOnly: true, skipThin,
  });
  const nightly: { step: string; prompt: string; system: string }[] = [];
  const skipped = await run(true, nightly);
  assert.equal(skipped.status, "no_evidence");
  assert.match(skipped.problems!.join(), /Too few good studies/);
  assert.equal(nightly.some((l) => l.step === "summary"), false);
  assert.equal((await run(false, [])).status, "ai_draft");
});

// ---- False alarms, and real mistakes ----

test("a dose the checker reports counts only if the draft mentions an amount", async () => {
  const dose = { ...allGood, problems: [{ type: "mentions_a_dose", index: 0, reason: "dose" }] };
  const draft = await goodDraft();
  assert.equal((await verifyDraft(claim, draft, { ask: fakeAsk({ check: dose }), efetch })).pass, true);
  const withDose = { ...draft, sentences: [{ ...draft.sentences![0], text: "A review found two tablets helped." }, draft.sentences![1]] };
  assert.equal((await verifyDraft(claim, withDose, { ask: fakeAsk({ check: dose }), efetch })).pass, false);
  for (const t of ["8 grams of salt", "a teaspoon of honey", "taken twice a day", "500 mg", "30 g daily", "two large glasses", "a high dose"]) assert.equal(mentionsAmount(t), true, t);
  for (const t of ["Drinking a large volume of water before a meal was linked with fullness.", "One randomized controlled trial found no difference.", "All-nighters harm attention."]) assert.equal(mentionsAmount(t), false, t);
});

test("other problems still fail the draft, wherever the checker says they are", async () => {
  for (const type of ["overstates_evidence", "wrong_population", "gives_personal_advice", "missing_important_caution"]) {
    for (const index of [0, 99, -1]) {
      const r = await verifyDraft(claim, await goodDraft(), { ask: fakeAsk({ check: { ...allGood, problems: [{ type, index, reason: "why" }] } }), efetch });
      assert.equal(r.pass, false, `${type} ${index}`);
      // A problem the checker can't place can't be fixed by rewording a line.
      assert.equal(Boolean(r.fixes), index === 0);
    }
  }
});

test("a source that says the opposite is never sent for rewording", async () => {
  // Like the hand sanitizer draft: "unclear", while its own review gives an answer.
  const log: { step: string; prompt: string; system: string }[] = [];
  const { check } = await checkAndFix(claim, await goodDraft(), {
    ask: fakeAsk({ check: bad(3, "contradicted") }), askFix: fakeAsk({ fix: { lines: [] } }, log), efetch,
  });
  assert.equal(check.pass, false);
  assert.equal(check.fixes, undefined);
  assert.equal(log.length, 0);
});

test("a rating that disagrees with the draft's own text goes to a person, and isn't reworded", async () => {
  // Seen on the live site: "Sugary drinks raise the risk of diabetes" rated Contradicts, with text
  // saying the risk goes up; and claims rated Unclear whose text plainly rejects them.
  const note = { pmid: "11111111", design: "systematic_review_meta_analysis", humans: true, sample_size: null, relevant: true } as const;
  const draft = (rating: string, direction: string) => {
    const n = { ...note, direction };
    return { rating, short: "", readers: { first: [n], second: [n], second_category: "general_health_claim" } } as never;
  };
  const reasons = (rating: string, direction: string, reads_as: "claim_holds" | "claim_is_wrong" | "not_settled") =>
    judge({ reads_as, reads_as_why: "", sentences: [], problems: [] }, draft(rating, direction), 0);
  assert.deepEqual(reasons("contradicts", "contradicts", "claim_is_wrong").reasons, []);
  assert.deepEqual(reasons("unclear", "unclear", "not_settled").reasons, []);
  assert.match(reasons("contradicts", "contradicts", "claim_holds").reasons.join(), /reads as if the claim holds, but the rating is Contradicts/);
  assert.match(reasons("unclear", "unclear", "claim_is_wrong").reasons.join(), /claim is wrong, but the rating is Unclear/);
  assert.match(reasons("unclear", "unclear", "claim_holds").reasons.join(), /the claim holds, but the rating is Unclear/);
  assert.equal(reasons("unclear", "unclear", "claim_holds").fixes, undefined);
});

test("a rewritten summary under Unclear must say it's unclear", () => {
  assert.equal(saysUnclear("Research indicates that multitasking is linked to slower performance."), false);
  assert.equal(saysUnclear("Studies show mixed results on coffee and tooth color."), true);
  assert.equal(saysUnclear("Research is insufficient to confirm that walnuts improve memory."), true);
});

// ---- One try at fixing ----

const fixLine = (over = {}) => ({ index: 1, remove: false, text: "Two trials found lower blood sugar.", pmids: ["22222222"], sites: [], ...over });

test("a line that failed is rewritten, the whole draft is checked again, and it's marked for a person", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const before = await goodDraft();
  const { draft, check } = await checkAndFix(claim, before, {
    ask: fakeAsk({ check: [bad(1), allGood] }, log), askFix: fakeAsk({ fix: { lines: [fixLine()] } }), efetch,
  });
  assert.equal(check.pass, true, check.reasons.join());
  assert.equal(check.fixed, true);
  assert.equal(draft.sentences![1].text, "Two trials found lower blood sugar.");
  assert.deepEqual([draft.sentences![0], draft.short, draft.rating], [before.sentences![0], before.short, before.rating]);
  // The study only that line cited is no longer listed as a source.
  assert.equal(draft.sources!.some((s) => s.pmid === "33333333"), false);
  assert.match(log[1].prompt, /Two trials found lower blood sugar/);
  assert.ok(check.cost_usd > 0);
});

test("a fix that fails again, breaks, or has no time leaves the first draft and its reasons", async () => {
  const before = await goodDraft();
  const again = await checkAndFix(claim, before, { ask: fakeAsk({ check: bad(1) }), askFix: fakeAsk({ fix: { lines: [fixLine()] } }), efetch });
  assert.equal(again.check.pass, false);
  assert.equal(again.draft, before);
  assert.match(again.check.reasons.join(" "), /Not in the study.*tried to fix this once/);
  const broke = await checkAndFix(claim, before, { ask: fakeAsk({ check: bad(1) }), askFix: fakeAsk({ fix: new Error("429") }), efetch });
  assert.equal(broke.draft, before);
  assert.equal(broke.check.pass, false);
  const log: { step: string; prompt: string; system: string }[] = [];
  await checkAndFix(claim, before, { ask: fakeAsk({ check: bad(1) }), askFix: fakeAsk({ fix: { lines: [fixLine()] } }, log), efetch, timeLeftMs: () => 30_000 });
  assert.equal(log.length, 0);
});

test("a rewrite that MedCheck's own rules refuse gets one more try, told why, with only one second check", async () => {
  // Seen Dec 28: "Exercise helps treat depression" needed one line narrowed, and the rewrite was refused without a word.
  const before = await goodDraft();
  const checks: { step: string; prompt: string; system: string }[] = [], tries: typeof checks = [];
  const good = await checkAndFix(claim, before, {
    ask: fakeAsk({ check: [bad(1), allGood] }, checks), efetch,
    askFix: fakeAsk({ fix: [{ lines: [fixLine({ text: "Only the higher dose helped." })] }, { lines: [fixLine()] }] }, tries),
  });
  assert.equal(good.check.pass, true, good.check.reasons.join());
  assert.deepEqual([tries.length, checks.length], [2, 2]);
  assert.match(tries[1].prompt, /last rewrite was refused: Mentions a dose/);

  // A number the source doesn't give is also caught by code, before the checker is paid.
  checks.length = 0; tries.length = 0;
  const never = await checkAndFix(claim, before, {
    ask: fakeAsk({ check: bad(1) }, checks), askFix: fakeAsk({ fix: { lines: [fixLine({ text: "It fell by 87.3 points." })] } }, tries), efetch,
  });
  assert.equal(never.check.pass, false);
  assert.equal(never.draft, before);
  assert.deepEqual([tries.length, checks.length], [2, 1]);
  assert.match(never.check.reasons.at(-1)!, /rules refused the new wording: .*87\.3/);

  // When the checker itself says no again, that's final.
  checks.length = 0; tries.length = 0;
  const no = await checkAndFix(claim, before, { ask: fakeAsk({ check: bad(1) }, checks), askFix: fakeAsk({ fix: { lines: [fixLine()] } }, tries), efetch });
  assert.equal(no.check.pass, false);
  assert.deepEqual([tries.length, checks.length], [1, 2]);
});

test("a Strong summary is asked up front to be plain, and a hedged one still stops the draft and is shown", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const short = "Studies suggest walking after meals may lower blood sugar.";
  const d = await draftClaim(claim, {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES }, summary: { ...GOOD_SUMMARY, short } }, log),
    findEvidence: async () => RECORDS,
  });
  assert.equal(d.status, "failed_validation");
  assert.match(d.problems!.join(" "), /hedges.*Studies suggest walking/);
  const asked = log.filter((l) => l.step === "summary");
  assert.equal(asked.length, 1);
  assert.match(asked[0].prompt, /"short" says so plainly.*If they didn't plainly find it, say what they did find/);
});

test("code refuses a rewrite that adds a source, a dose, a clash with the rating, or skips a line", async () => {
  const d = await goodDraft();
  const fixes = [{ index: 1, reason: "x" }];
  assert.ok(applyFixes(claim, d, fixes, [fixLine()]));
  assert.equal(applyFixes(claim, d, fixes, [fixLine({ pmids: ["99999999"] })]), null);
  assert.equal(applyFixes(claim, d, fixes, [fixLine({ pmids: [] })]), null);
  assert.equal(applyFixes(claim, d, fixes, [fixLine({ text: "Take a 500 mg dose." })]), null);
  assert.equal(applyFixes(claim, d, fixes, []), null);
  // The rating is Strong here, so a summary that backs down can't slip in under it.
  assert.equal(applyFixes(claim, d, [{ index: 3, reason: "x" }], [fixLine({ index: 3, text: "It is unclear if walking helps." })]), null);
  // The only limitation can't be dropped.
  assert.equal(applyFixes(claim, d, [{ index: 2, reason: "x" }], [fixLine({ index: 2, remove: true })]), null);
  // A line the checker didn't flag is never changed.
  const extra = applyFixes(claim, d, fixes, [fixLine(), fixLine({ index: 0, text: "Changed." })]);
  assert.equal(extra!.sentences![0].text, d.sentences![0].text);
});

// ---- Well-studied claims ----

test("new claims: the best studied first, thin ones skipped, and a busy PubMed skips nothing for good", async () => {
  const counts: Record<string, number> = { a: 2, b: 40, c: 3 };
  const r = await pickWellStudied(["a", "b", "c", "busy"], async (c) => { if (c === "busy") throw new Error("429"); return counts[c]; });
  assert.deepEqual(r, { keep: ["b", "c"], thin: ["a"] });
  let term = "";
  assert.equal(await countGoodStudies("Laughing boosts your immune system", async (t) => { term = t; return { count: 7 }; }), 7);
  assert.match(term, /laughter/);
  assert.match(term, /Randomized Controlled Trial/);
});

test("a skipped claim is remembered but doesn't use up the night's number", () => {
  const row = (claim_text: string, outcome: string) => ({ claim_text, checker: { outcome }, est_cost_usd: 0 });
  assert.deepEqual(sumRows([row("A", THIN), row("B", CUT_OFF), row("C", "no draft: no evidence")]), { tried: 1, spent_usd: 0, done: ["A", "B", "C"], finished: 1 });
});

// ---- From the Dec 27 accuracy test ----

test("one study against a claim doesn't make it False when other good studies couldn't tell", () => {
  // Claim 7, "8 glasses of water a day": one review against, two that couldn't tell. The team says Unclear.
  const water = [note({ direction: "contradicts", link_only: true }), note({ pmid: "2", direction: "unclear" }), note({ pmid: "3", direction: "unclear" })];
  const r = rate(water);
  assert.equal(r.rating, "unclear");
  assert.match(r.trace.at(-1)!, /Only one study goes against it/);
  // A second study against it settles it, and so does one review with nothing else in doubt.
  assert.equal(rate([...water, note({ pmid: "4", direction: "no_effect" })]).rating, "contradicts");
  assert.equal(rate([water[0]]).rating, "contradicts");
});

test("false claims from the accuracy test are searched under the names papers use", () => {
  const first = (c: string) => claimIdeas(c).map((i) => i[0]);
  assert.deepEqual(first("Antibiotics can treat colds and the flu"), ["antibiotics", "colds and the flu"]);
  assert.deepEqual(first("Cold weather directly causes you to catch a cold"), ["cold weather", "catch a cold"]);
  // "Dirty skin" and "washing" are one idea here, not two.
  assert.deepEqual(first("Acne is caused by dirty skin, so washing more will clear it"), ["acne", "dirty skin"]);
});

test("the checker reads every sentence, and says why, before it says how the text reads", () => {
  assert.deepEqual(Object.keys(CheckSentencesSchema.shape), ["sentences", "problems", "reads_as_why", "reads_as"]);
});
