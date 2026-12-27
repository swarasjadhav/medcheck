// Fixes from the second accuracy test: the checker keeps the claim's polarity, rates from the same
// studies as the drafter, studies that test a claim and find no effect still count, thin topics
// get a wider search, a too-long one-line summary is retried, and small or some-people effects
// are rated Limited the same way by both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, NOTE_RULES } from "../api/_lib/agent.js";
import { _setTestHooks, findEvidence } from "../api/_lib/pubmed.js";
import { rate, type StudyNote } from "../api/_lib/rubric.js";
import { verifyDraft } from "../api/_lib/verify.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const base = { sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] } };
const note = (pmid: string, design: StudyNote["design"], direction: StudyNote["direction"], extra: Partial<StudyNote> = {}): StudyNote =>
  ({ pmid, design, humans: true, sample_size: design === "rct" ? 300 : null, direction, relevant: true, ...extra });

test("note rules keep the claim's polarity: a review finding no link is no_effect, never supports", () => {
  assert.match(NOTE_RULES, /exactly as it is written, even when the claim is false/);
  assert.match(NOTE_RULES, /no link .* is no_effect, never supports/);
  assert.match(NOTE_RULES, /including studies that found no effect/);
});

test("both the drafter and the checker are given the same note rules", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }, log), findEvidence: async () => RECORDS,
  });
  assert.ok(log.find((l) => l.step === "notes")!.prompt.includes(NOTE_RULES));
  const checkLog: typeof log = [];
  const agree = { category: "general_health_claim", studies: SUPPORTING_NOTES, websites: [],
    sentences: [0, 1, 2, 3].map((index) => ({ index, verdict: "supported", reason: "ok" })), reads_as: "claim_holds", problems: [] };
  await verifyDraft("Walking after meals lowers blood sugar", d, { ask: fakeAsk({ check: agree }, checkLog), efetch: async (ids) => RECORDS.filter((r) => ids.includes(r.pmid)) });
  // The checker's model is the second reader while drafting, with the same rules.
  const second = log.find((l) => l.step === "check_notes")!;
  assert.ok(second.prompt.includes(NOTE_RULES));
  // It doesn't see the first reader's notes or the rating.
  assert.doesNotMatch(second.prompt, /"direction"|strong/i);
});

test("the checker reads every study the rating came from, not only the cited ones", async () => {
  const fourth = { pmid: "44444444", title: "Review D", journal: "J4", year: 2020, publicationTypes: ["Meta-Analysis"], abstract: "Abstract D" };
  const records = [...RECORDS, fourth];
  const notes = [...SUPPORTING_NOTES, note("44444444", "systematic_review_meta_analysis", "supports")];
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, notes: { studies: notes }, summary: GOOD_SUMMARY }), findEvidence: async () => records,
  });
  assert.deepEqual(d.rated, ["11111111", "22222222", "33333333", "44444444"]);
  let asked: string[] = [];
  const agree = { category: "general_health_claim", studies: notes, websites: [],
    sentences: [0, 1, 2, 3].map((index) => ({ index, verdict: "supported", reason: "ok" })), reads_as: "claim_holds", problems: [] };
  const r = await verifyDraft("Walking after meals lowers blood sugar", d, {
    ask: fakeAsk({ check_notes: agree, check: agree }), efetch: async (ids) => { asked = ids; return records.filter((x) => ids.includes(x.pmid)); },
  });
  assert.ok(asked.includes("44444444"), "the uncited study is fetched for the checker too");
  assert.equal(r.pass, true, r.reasons.join("; "));
});

test("when no study found tests the claim itself, it searches once more with simpler words", async () => {
  const offTopic = SUPPORTING_NOTES.map((s) => ({ ...s, relevant: false }));
  const more = [{ pmid: "55555555", title: "Trial E", journal: "J5", year: 2019, publicationTypes: ["Randomized Controlled Trial"], abstract: "Abstract E" }];
  let searches = 0;
  const log: { step: string; prompt: string; system: string }[] = [];
  let notesCall = 0;
  const ask = (async (step: string, schema: unknown, system: string, prompt: string, max: number) => {
    if (step === "notes") {
      notesCall++;
      return { data: { studies: notesCall === 1 ? offTopic : [note("55555555", "rct", "no_effect")] }, usage: { input_tokens: 1, output_tokens: 1 } };
    }
    return fakeAsk({ ...base, words: [base.words, { topic: ["walk"], outcome: ["glucose"] }], summary: GOOD_SUMMARY,
      check_notes: { category: "general_health_claim", studies: [...offTopic, note("55555555", "rct", "no_effect")], websites: [] } }, log)(step as "sort", schema as never, system, prompt, max);
  }) as Parameters<typeof draftClaim>[1]["ask"];
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask, findEvidence: async () => (++searches === 1 ? RECORDS : more),
  });
  assert.equal(searches, 2);
  assert.match(log.filter((l) => l.step === "words")[1].prompt, /none tested this exact claim/);
  assert.equal(notesCall, 2);
  assert.notEqual(d.status, "no_evidence", "the trial from the second search counts, even though it found no effect");
});

test("no evidence keeps each study's note, so the team can see why none counted", async () => {
  const offTopic = SUPPORTING_NOTES.map((s) => ({ ...s, relevant: false }));
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, notes: { studies: offTopic } }), findEvidence: async () => RECORDS,
  });
  assert.equal(d.status, "no_evidence");
  assert.ok(d.trace?.some((t) => /PMID 11111111: .*not about this claim/.test(t)));
});

test("a one-line summary that keeps coming back too long is retried, then replaced by the first cited sentence", async () => {
  const long = { ...GOOD_SUMMARY, short: "x ".repeat(100) };
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, notes: { studies: SUPPORTING_NOTES }, summary: [long, long, long] }, log), findEvidence: async () => RECORDS,
  });
  assert.equal(log.filter((l) => l.step === "summary").length, 3);
  assert.match(log.filter((l) => l.step === "summary")[1].prompt, /was 200 characters/);
  assert.equal(d.status, "ai_draft");
  assert.equal(d.short, GOOD_SUMMARY.sentences[0].text);
});

test("the summary is told to stay on the claim's own people, not a narrower group", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }, log), findEvidence: async () => RECORDS,
  });
  assert.match(log.find((l) => l.step === "summary")!.prompt, /narrower group .* say it as a limitation/);
});

test("good studies agreeing on a small or some-people effect are Limited, even with others finding no effect", () => {
  const notes = [
    note("1", "systematic_review_meta_analysis", "supports", { small_effect: true }),
    note("2", "systematic_review_meta_analysis", "mixed", { small_effect: true }),
    note("3", "systematic_review_meta_analysis", "no_effect"),
    note("4", "systematic_review_meta_analysis", "no_effect"),
  ];
  const r = rate(notes);
  assert.equal(r.rating, "limited");
  assert.match(r.trace.at(-1)!, /small or only in some people, so: Limited/);
  // One such study alone is not enough: that stays Unclear.
  assert.equal(rate([notes[0], notes[2], notes[3]]).rating, "unclear");
  // A good study with a clear effect beside reviews finding none is a conflict, not this pattern.
  assert.equal(rate([...notes, note("5", "systematic_review_meta_analysis", "supports")]).rating, "unclear");
});

test("Contradicts needs the good studies to agree, like Strong does", () => {
  const against = [
    note("1", "systematic_review_meta_analysis", "no_effect"),
    note("2", "systematic_review_meta_analysis", "no_effect"),
    note("3", "systematic_review_meta_analysis", "contradicts"),
    note("4", "systematic_review_meta_analysis", "no_effect"),
  ];
  assert.equal(rate(against).rating, "contradicts");
  assert.equal(rate([...against, note("5", "systematic_review_meta_analysis", "supports")]).rating, "contradicts"); // 4 to 1
  const split = [against[0], against[1], note("5", "systematic_review_meta_analysis", "supports"), note("6", "cohort", "no_effect")];
  assert.equal(rate(split).rating, "unclear"); // 2 to 1 is not consistent enough
});

test("a thin topic also gets the best matches of any study type", async () => {
  const terms: string[] = [];
  _setTestHooks({
    sleep: async () => {},
    fetch: async (url) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith("esearch.fcgi")) {
        const term = u.searchParams.get("term") ?? "";
        terms.push(term);
        const pmids = term.includes("Cohort Studies") || term.includes("systematic[sb]") || term.includes("Randomized") ? [] : ["12345678"];
        return Response.json({ esearchresult: { count: String(pmids.length), idlist: pmids } });
      }
      return new Response("<PubmedArticleSet></PubmedArticleSet>");
    },
  });
  await findEvidence(["knuckle cracking"], ["arthritis"]);
  assert.equal(terms.length, 4);
  assert.match(terms[3], /AND hasabstract AND hasabstract/);
});
