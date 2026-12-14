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

test("an off-topic website page is left out of the summary, so it can't be cited", async () => {
  const pages = [
    { id: "S1", url: "https://medlineplus.gov/benefitsofexercise.html", title: "Benefits of Exercise", site: "MedlinePlus", quotes: ["Exercise helps control weight."] },
    { id: "S2", url: "https://medlineplus.gov/depression.html", title: "Depression", site: "MedlinePlus", quotes: ["Exercise can help with depression."] },
  ];
  const siteNotes = { pages: [{ id: "S1", relevant: false, direction: "unclear" }, { id: "S2", relevant: true, direction: "supports" }] };
  const citesS1 = { ...GOOD_SUMMARY, sentences: [...GOOD_SUMMARY.sentences, { text: "Exercise helps control weight.", pmids: [], sites: ["S1"] }] };
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Exercise helps treat depression", {
    ask: fakeAsk({ ...base, site_notes: siteNotes, summary: [citesS1, GOOD_SUMMARY] }, log),
    findEvidence: async () => RECORDS, findSites: async () => ({ pages, cost_usd: 0 }),
  });
  const prompt = log.find((l) => l.step === "summary")!.prompt;
  assert.doesNotMatch(prompt, /Benefits of Exercise/);
  assert.match(prompt, /only website ids you may use are S2/);
  assert.equal(d.status, "ai_draft"); // the second try, without S1
  assert.ok(!(d.sources ?? []).some((s) => s.site_id === "S1"));
});

test("when the first PubMed search finds almost nothing, it tries simpler words before giving up", async () => {
  const searches: string[][] = [];
  const log: { step: string; prompt: string; system: string }[] = [];
  const words = [{ topic: ["vitamin c supplementation"], outcome: ["common cold incidence"] }, { topic: ["vitamin c", "ascorbic acid"], outcome: ["common cold"] }];
  const d = await draftClaim("Vitamin C prevents the common cold", {
    ask: fakeAsk({ ...base, words, summary: GOOD_SUMMARY }, log),
    findEvidence: async (topic) => { searches.push(topic); return searches.length === 1 ? [] : RECORDS; },
    findSites: noSites,
  });
  assert.equal(searches.length, 2);
  assert.deepEqual(searches[1], ["vitamin c", "ascorbic acid"]);
  assert.match(log.filter((l) => l.step === "words")[1].prompt, /simpler search phrases/);
  assert.equal(d.status, "ai_draft");
});

test("no evidence says why, and a PubMed outage is named instead of hidden", async () => {
  let searches = 0;
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = await draftClaim("Vitamin C prevents the common cold", {
    ask: fakeAsk({ ...base }, log), findEvidence: async () => { searches++; throw new Error("PubMed esearch.fcgi failed with HTTP 403"); },
    findSites: noSites, sleep: async () => {},
  });
  assert.equal(d.status, "no_evidence");
  assert.equal(d.pubmed_failed, true);
  assert.equal(searches, 2); // the same search once more, not simpler words
  assert.equal(log.filter((l) => l.step === "words").length, 1);
  assert.match(d.problems![0], /PubMed couldn't be searched \(PubMed esearch.fcgi failed with HTTP 403\)/);
});

test("PubMed busy once: the same search runs again and the claim still gets its studies", async () => {
  let searches = 0;
  const waits: number[] = [];
  const d = await draftClaim("Exercise helps treat depression", {
    ask: fakeAsk({ ...base, summary: GOOD_SUMMARY }),
    findEvidence: async () => { if (++searches === 1) throw new Error("PubMed esearch.fcgi kept failing after 4 tries"); return RECORDS; },
    findSites: noSites, sleep: async (ms) => void waits.push(ms),
  });
  assert.equal(d.status, "ai_draft");
  assert.equal(d.pubmed_failed, undefined);
  assert.deepEqual(waits, [5000]);
  assert.ok((d.sources ?? []).length > 0);
});

test("claims that found studies before still get a sourced draft (exercise and depression, outdoors and nearsightedness)", async () => {
  for (const claim of ["Exercise helps treat depression", "Spending time outdoors reduces nearsightedness in kids"]) {
    let searches = 0;
    const d = await draftClaim(claim, {
      ask: fakeAsk({ ...base, summary: GOOD_SUMMARY }), findEvidence: async () => { searches++; return RECORDS; }, findSites: noSites,
    });
    assert.equal(d.status, "ai_draft", claim);
    assert.equal(searches, 1, "no extra search when the first one found enough");
    assert.ok((d.sources ?? []).length > 0, claim);
  }
});

test("study notes written as \"PMID 11111111\" still count", async () => {
  const notes = { studies: SUPPORTING_NOTES.map((n: { pmid: string }) => ({ ...n, pmid: `PMID ${n.pmid}` })) };
  const d = await draftClaim("Walking after meals lowers blood sugar", { ask: fakeAsk({ ...base, notes, summary: GOOD_SUMMARY }), findEvidence: async () => RECORDS, findSites: noSites });
  assert.equal(d.status, "ai_draft");
  assert.equal(d.rating, "strong");
});

test("a Gemini call that times out is tried once more; a busy Google server up to three more times", async () => {
  resetPacing();
  const timeout = Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
  const busy = Object.assign(new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'), { status: 503 });
  for (const [fail, tries] of [[timeout, 2], [busy, 4]] as const) {
    let calls = 0;
    const c = clock();
    const out = await paced(async () => { if (++calls === 1) throw fail; return OK; }, c)(req);
    assert.equal(out, OK);
    assert.equal(calls, 2);
    assert.ok(c.waits.includes(5000));
    resetPacing();
    calls = 0;
    const c2 = clock();
    await assert.rejects(paced(async () => { calls++; throw fail; }, c2)(req));
    assert.equal(calls, tries, `tries for ${fail.message.slice(0, 20)}`);
    resetPacing();
  }
  // A busy server that clears on the third try gets an answer, after waits of 5 and 10 seconds.
  let calls = 0;
  const c = clock();
  assert.equal(await paced(async () => { if (++calls < 3) throw busy; return OK; }, c)(req), OK);
  assert.ok(c.waits.includes(5000) && c.waits.includes(10000));
  resetPacing();
  const daily = tooMany(`,"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"`);
  assert.match(friendlyGeminiError(daily), /midnight Pacific time \(2 AM Central\)/);
});
