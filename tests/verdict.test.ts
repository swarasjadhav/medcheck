// The verdict and the confidence, and the one evidence record they come from.
// No network calls, no AI calls.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { CONSENT_VERSION, runAnswer, type AnswerDeps } from "../api/_lib/answer.js";
import { draftClaim, numberProblems, type Draft } from "../api/_lib/agent.js";
import { _clearEvidence, getEvidence, IncompleteSearch, publicEvidence } from "../api/_lib/evidence.js";
import { withAssessment } from "../api/_lib/evidence-draft.js";
import { claimEvidence } from "../api/_lib/claim-evidence.js";
import { searchAutoPublishOn } from "../api/_lib/drafts.js";
import { research, type Evidence } from "../api/_lib/research.js";
import { rate, type StudyNote } from "../api/_lib/rubric.js";
import { assess } from "../api/_lib/verdict.js";
import { verifyDraft } from "../api/_lib/verify.js";
import { fakeAsk, fakeSearch, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

beforeEach(_clearEvidence);
const { VERDICTS, CONFIDENCE } = (await import("../src/lib/verdicts.js")) as { VERDICTS: Record<string, unknown>; CONFIDENCE: Record<string, unknown> };

let n = 0;
const note = (design: StudyNote["design"], direction: StudyNote["direction"], over: Partial<StudyNote> = {}): StudyNote =>
  ({ pmid: String(++n), design, humans: true, sample_size: 500, direction, relevant: true, ...over });
const go = (notes: StudyNote[], over: Partial<Parameters<typeof assess>[0]> = {}) =>
  assess({ rating: rate(notes).rating, first: notes, second: notes, claim: "Walking lowers blood sugar", ...over });
const REVIEW = "systematic_review_meta_analysis";

test("several good studies that agree: Supported, high confidence", () => {
  const a = go([note(REVIEW, "supports"), note(REVIEW, "supports"), note("rct", "supports")]);
  assert.deepEqual([a.verdict, a.confidence, a.rating], ["supported", "high", "strong"]);
  assert.equal(a.lowered.length, 0);
  assert.match(a.why[0], /3 sources .*2 reviews or guidelines and 1 controlled trial/);
});

test("good studies against: Contradicted; with some studies for it: Mostly Contradicted", () => {
  assert.equal(go([note(REVIEW, "no_effect"), note(REVIEW, "contradicts"), note("rct", "no_effect")]).verdict, "contradicted");
  const some = go([note(REVIEW, "no_effect"), note(REVIEW, "contradicts"), note("rct", "no_effect", { sample_size: 50 }), note("rct", "supports", { sample_size: 50 })]);
  assert.equal(some.verdict, "mostly_contradicted");
  assert.notEqual(some.confidence, "high");
  assert.equal(some.studies.filter((s) => s.conflicting).length, 1);
});

test("too few studies is Insufficient Evidence, never Contradicted; studies that disagree are Mixed", () => {
  const few = go([note("cohort", "no_effect")]);
  assert.deepEqual([few.verdict, few.confidence], ["insufficient", "very_low"]);
  assert.equal(go([]).verdict, "insufficient");
  const mixed = go([note(REVIEW, "supports"), note(REVIEW, "no_effect")]);
  assert.equal(mixed.verdict, "mixed");
  assert.ok(["low", "very_low"].includes(mixed.confidence));
});

test("lab and animal studies are named but don't count", () => {
  const a = go([note("animal_or_lab", "supports", { humans: false }), note("animal_or_lab", "supports", { humans: false })]);
  assert.equal(a.verdict, "insufficient");
  assert.match(a.why.join(" "), /2 lab or animal studies .* don't count toward the verdict/);
});

test("studies a counted review already pools aren't independent proof", () => {
  const notes = [note(REVIEW, "supports"), note("rct", "supports"), note("rct", "supports")];
  const free = go(notes), pooled = go(notes, { references: new Map([[notes[0].pmid, [notes[1].pmid, notes[2].pmid]]]) });
  assert.equal(free.confidence, "high");
  assert.equal(pooled.confidence, "moderate");
  assert.match(pooled.lowered.join(" "), /already counted inside one review/);
  // The rating itself, which the accuracy test measures, doesn't move.
  assert.equal(free.verdict, pooled.verdict);
});

test("confidence drops for links, conflict, narrow groups, small studies, reader disagreement and gaps in the search", () => {
  const base = () => [note(REVIEW, "supports"), note(REVIEW, "supports"), note("rct", "supports")];
  assert.equal(go(base(), { gaps: ["ClinicalTrials.gov"] }).confidence, "moderate");
  const links = go([note(REVIEW, "supports", { link_only: true }), note(REVIEW, "supports", { link_only: true })], { rating: "limited" });
  assert.match(links.lowered.join(" "), /can't show that one thing causes/);
  const conflict = go([...base(), note(REVIEW, "no_effect")], { rating: "strong" });
  assert.match(conflict.lowered.join(" "), /point the other way/);
  const small = go([note("rct", "supports", { sample_size: 40 }), note("rct", "supports", { sample_size: 40 })], { rating: "limited" });
  assert.match(small.lowered.join(" "), /about 80 people/);
  const first = base();
  const split = assess({ rating: "limited", claim: "x", first, second: first.map((s, i) => (i < 2 ? { ...s, direction: "no_effect" as const } : s)) });
  assert.match(split.lowered.join(" "), /readers read several/);
});

test("every verdict and confidence has a name and a meaning, and no reason has a percentage or a claim to be GRADE", () => {
  assert.deepEqual(Object.keys(VERDICTS).sort(), ["contradicted", "insufficient", "mixed", "mostly_contradicted", "mostly_supported", "supported"]);
  assert.deepEqual(Object.keys(CONFIDENCE).sort(), ["high", "low", "moderate", "very_low"]);
  const text = JSON.stringify([go([note(REVIEW, "supports")]), go([]), VERDICTS, CONFIDENCE]);
  assert.doesNotMatch(text, /%|GRADE|\u2014|\u2013/);
});

const CLAIM = "Walking after meals lowers blood sugar";
const wide = { esearch: async () => ({ count: 3, pmids: RECORDS.map((r) => r.pmid) }), efetch: async () => RECORDS.map((r) => ({ ...r, title: `Walking and blood glucose: ${r.title}` })) };

test("one record serves the summary and the rating; an unfinished search isn't kept", async () => {
  let searches = 0, ok = false;
  const deps = { research: async (c: string, o?: object) => { searches++; return research(c, fakeSearch(ok ? wide : { esearch: async () => { throw new Error("down"); } }), { ...o, ms: 300 }); } };
  assert.equal((await getEvidence(CLAIM, deps)).complete, false);
  ok = true;
  const a = await getEvidence(CLAIM, deps), b = await getEvidence(` ${CLAIM.toUpperCase()}? `, deps);
  assert.equal(searches, 2);
  assert.equal(a, b);
});

test("the names the AI suggests are used to search, and a failed suggestion changes nothing", async () => {
  const seen: unknown[] = [];
  const search = async (c: string, o?: { terms?: unknown }) => { seen.push(o?.terms); return research(c, fakeSearch(wide), { ms: 300 }); };
  await getEvidence(CLAIM, { research: search, fresh: true, ask: fakeAsk({ terms: { question: "q", exposure: ["walking"], outcome: ["blood glucose"], mechanisms: [], factors: [] } }) });
  await getEvidence(CLAIM, { research: search, fresh: true, ask: fakeAsk({ terms: new Error("busy") }) });
  assert.deepEqual((seen[0] as { outcome: string[] }).outcome, ["blood glucose"]);
  assert.equal(seen[1], null);
});

test("what the app gets has every paper and reason, but no abstract", async () => {
  const e = await research(CLAIM, fakeSearch(wide), { ms: 300 });
  const p = publicEvidence(e);
  assert.equal(p.papers.length, 3);
  assert.doesNotMatch(JSON.stringify(p), /Abstract A/);
});

const drafted = async (e: Evidence) => withAssessment(CLAIM, await draftClaim(CLAIM, {
  ask: fakeAsk({ sort: { category: "general_health_claim" }, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }), codeSearchOnly: true, findDirect: async () => e.records }), e);

test("a finished draft carries its verdict, its confidence and its search", async () => {
  const d = await drafted(await research(CLAIM, fakeSearch(wide), { ms: 300 }));
  assert.equal(d.status, "ai_draft");
  assert.equal(d.assessment?.verdict, "supported");
  assert.equal(d.research?.papers.find((p) => p.pmid === "11111111")?.finding, "supports");
});

test("an unfinished search gives no draft, no rating, uses no daily answer and isn't remembered", async () => {
  const e = await research(CLAIM, fakeSearch({ esearch: async () => { throw new Error("down"); } }), { ms: 300 });
  const d = await draftClaim(CLAIM, { ask: fakeAsk({ sort: { category: "general_health_claim" } }), codeSearchOnly: true, findDirect: async () => { throw new IncompleteSearch(e); } });
  assert.deepEqual([d.status, d.rating], ["incomplete_search", undefined]);
  const calls: string[] = [];
  const deps: AnswerDeps = {
    enabled: async () => true, userId: "u", isBlocked: async () => false, consentVersion: async () => CONSENT_VERSION, cached: async () => null,
    prepare: async () => publicEvidence(e), takeQuota: async () => { calls.push("quota"); return true; }, draft: async () => { calls.push("draft"); return d; },
    verify: async () => { throw new Error("never"); }, addSpend: async () => {}, record: async () => { calls.push("record"); return null; }, saveDraft: async () => null, sendToTeam: async () => { calls.push("team"); },
  };
  const r = await runAnswer(CLAIM, deps);
  assert.equal(r.body.status, "incomplete_search");
  assert.match(String(r.body.message), /doesn't mean there are no studies/);
  assert.deepEqual(calls, []);
  // The same when the search fails later, inside the draft.
  const late = await runAnswer(CLAIM, { ...deps, prepare: undefined });
  assert.equal(late.body.status, "incomplete_search");
  assert.deepEqual(calls, ["quota", "draft"]);
});

test("the checker refuses a retracted study and a number the source doesn't have", async () => {
  const d = await draftClaim(CLAIM, { ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["glucose"] }, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }), findEvidence: async () => RECORDS });
  const pulled = await verifyDraft(CLAIM, d, { ask: fakeAsk({}), efetch: async () => RECORDS.map((r, i) => (i ? r : { ...r, notice: { kind: "retracted" as const } })) });
  assert.equal(pulled.pass, false);
  assert.match(pulled.reasons[0], /11111111 as retracted/);
  const made: Draft = { ...d, sentences: [{ text: "Blood sugar fell 47%.", pmids: ["11111111"] }] };
  const wrong = await verifyDraft(CLAIM, made, { ask: fakeAsk({}), efetch: async () => RECORDS });
  assert.match(wrong.reasons.join(" "), /number its sources don't give: 47/);
  assert.deepEqual(numberProblems({ short: "ok", sentences: made.sentences!, limitations: [] }, [{ ...RECORDS[0], abstract: "It fell 47%." }], [], CLAIM), []);
});

test("a person approves new ratings unless the setting says true", () => {
  const before = process.env.AI_SEARCH_AUTO_PUBLISH;
  delete process.env.AI_SEARCH_AUTO_PUBLISH;
  assert.equal(searchAutoPublishOn(), false);
  process.env.AI_SEARCH_AUTO_PUBLISH = "true";
  assert.equal(searchAutoPublishOn(), true);
  if (before === undefined) delete process.env.AI_SEARCH_AUTO_PUBLISH; else process.env.AI_SEARCH_AUTO_PUBLISH = before;
});

/** A fake database: each table answers with one result. Missing tables answer with an error. */
const db = (tables: Record<string, unknown>) => ({ from: (t: string) => {
  const out = t in tables ? { data: tables[t], error: null } : { data: null, error: { message: `relation "${t}" does not exist` } };
  const q: Record<string, unknown> = { then: (f: (v: unknown) => unknown) => Promise.resolve(out).then(f) };
  for (const m of ["select", "eq", "in", "order", "limit", "maybeSingle"]) q[m] = () => q;
  return q;
} }) as never;

test("a claim's page gets its evidence only when it's published, and only reasons that fit its rating", async () => {
  const content = { ai: { assessment: { rating: "strong", verdict: "supported" }, research: { complete: true } } };
  assert.equal(await claimEvidence(db({ claims: { id: "a", verdict: "strong", status: "paused" } }), "a"), null);
  // Before the migration: the other tables are missing, and it still works.
  const ok = await claimEvidence(db({ claims: { id: "a", verdict: "strong", status: "published" }, claim_drafts: { content } }), "a");
  assert.equal(ok?.assessment?.verdict, "supported");
  assert.deepEqual([ok?.history, ok?.notices, ok?.watch], [[], [], undefined]);
  const overruled = await claimEvidence(db({ claims: { id: "a", verdict: "unclear", status: "published" }, claim_drafts: { content } }), "a");
  assert.equal(overruled?.assessment, undefined);
});

test("several papers from one registered trial count once", () => {
  const notes = [note("rct", "supports", { sample_size: 900 }), note("rct", "supports", { sample_size: 200 }), note("rct", "supports", { sample_size: 100 })];
  const same = new Map(notes.map((x) => [x.pmid, ["NCT01234567"]]));
  const apart = go(notes), once = go(notes, { registered: same });
  assert.equal(apart.counts.counted, 3);
  assert.equal(once.counts.counted, 1);
  assert.ok(once.studies.find((s) => s.pmid === notes[0].pmid)!.counted, "the largest one speaks for the trial");
  assert.match(once.why.join(" "), /2 papers report a trial we already counted/);
  const order = ["very_low", "low", "moderate", "high"];
  assert.ok(order.indexOf(once.confidence) < order.indexOf(apart.confidence));
});
