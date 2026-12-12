// Google's per-minute limit, which claims the AI answers, and website ids in summaries.
import assert from "node:assert/strict";
import { test } from "node:test";
import { citeInstructions, draftClaim, SORT_GROUPS } from "../api/_lib/agent.js";
import { friendlyGeminiError, isDailyLimit, paced, resetPacing, retryDelayMs, type GenFn, type GenResult } from "../api/_lib/gemini.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const OK: GenResult = { text: "{}", finishReason: "STOP", blockReason: null, web: [], usage: { input_tokens: 1, output_tokens: 1 } };
const req = { model: "gemini-3.1-flash-lite", system: "", prompt: "", maxTokens: 10 };
const tooMany = (extra = "") => Object.assign(new Error(`{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"${extra}}}`), { status: 429 });

function clock() {
  let t = 0;
  const waits: number[] = [];
  return { waits, now: () => t, sleep: async (ms: number) => { waits.push(ms); t += ms; } };
}

test("calls to one model are spaced out so they stay under the free tier's per-minute limit", async () => {
  resetPacing();
  delete process.env.GEMINI_MIN_GAP_MS;
  const c = clock();
  const gen = paced(async () => OK, c);
  await gen(req); await gen(req); await gen(req);
  assert.deepEqual(c.waits, [4500, 4500]);
  await gen({ ...req, model: "gemini-3.5-flash-lite" }); // another model has its own limit
  assert.equal(c.waits.length, 2);
  process.env.GEMINI_MIN_GAP_MS = "0"; // the paid tier
  resetPacing();
  const c2 = clock();
  const fast = paced(async () => OK, c2);
  await fast(req); await fast(req);
  assert.deepEqual(c2.waits, []);
  delete process.env.GEMINI_MIN_GAP_MS;
});

test("a per-minute 429 waits as long as Google asks and tries again", async () => {
  resetPacing();
  const c = clock();
  let calls = 0;
  const inner: GenFn = async () => { calls++; if (calls < 3) throw tooMany(`,"details":[{"retryDelay":"12s"}]`); return OK; };
  const out = await paced(inner, c)(req);
  assert.equal(out, OK);
  assert.equal(calls, 3);
  assert.ok(c.waits.includes(12000));
});

test("a daily limit, or a wait longer than the time left, is not retried", async () => {
  resetPacing();
  const daily = tooMany(`,"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"`);
  assert.ok(isDailyLimit(daily));
  let calls = 0;
  await assert.rejects(paced(async () => { calls++; throw daily; }, clock())(req));
  assert.equal(calls, 1);
  assert.match(friendlyGeminiError(daily), /for today/);
  resetPacing();
  calls = 0;
  await assert.rejects(paced(async () => { calls++; throw tooMany(`,"retryDelay":"50s"`); }, { ...clock(), retryBudgetMs: 30_000 })(req));
  assert.equal(calls, 1);
  assert.equal(retryDelayMs(tooMany(`,"retryDelay":"7.5s"`)), 7500);
  assert.match(friendlyGeminiError(tooMany()), /per-minute/);
});

test("common supplement, exercise, vaccine and medicine myths are general claims; personal ones are not", () => {
  for (const c of ["Vitamin C prevents the common cold", "Multivitamins prevent heart disease", "Exercise helps treat depression", "Antibiotics can treat colds", "The MMR vaccine causes autism"]) {
    assert.ok(SORT_GROUPS.split("- treatment_or_medication_claim")[0].includes(c), c);
  }
  assert.match(SORT_GROUPS, /treatment_or_medication_claim:.*Ibuprofen is safer than acetaminophen for kids/);
  assert.match(SORT_GROUPS, /medicine for children/);
  assert.match(SORT_GROUPS, /dosing:/);
});

const base = { sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES } };
const noSites = async () => ({ pages: [], cost_usd: 0 });

test("with no website pages, a made-up website id is dropped instead of failing every line", async () => {
  const withS1 = { ...GOOD_SUMMARY, sentences: GOOD_SUMMARY.sentences.map((l: object) => ({ ...l, sites: ["S1"] })) };
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Walking after meals lowers blood sugar", { ask: fakeAsk({ ...base, summary: withS1 }, log), findEvidence: async () => RECORDS, findSites: noSites });
  assert.equal(d.status, "ai_draft");
  assert.ok(d.sentences!.every((l) => (l.sites ?? []).length === 0));
  const prompt = log.find((l) => l.step === "summary")!.prompt;
  assert.match(prompt, /no website pages/);
  assert.doesNotMatch(prompt, /like S1/);
});

test("the summary prompt names the website ids it may use", () => {
  assert.match(citeInstructions(true, ["S1", "S2"]), /only website ids you may use are S1, S2/);
  assert.match(citeInstructions(false, ["S1"]), /"pmids" must be an empty list/);
});
