// The direct search: code finds the articles in PubMed, Europe PMC, MedlinePlus and
// ClinicalTrials.gov, and the AI only summarizes what was found. No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, type Draft } from "../api/_lib/agent.js";
import { CONSENT_VERSION, NOT_ENOUGH_EVIDENCE, UNREVIEWED_LABEL, publicAnswer, runAnswer, runSourceSearch, type AnswerDeps } from "../api/_lib/answer.js";
import { europePmcQuery, parseEuropePmc, type EuropePmcHit } from "../api/_lib/europepmc.js";
import { parseTrials } from "../api/_lib/clinicaltrials.js";
import { findDirectEvidence, findQuickLinks, MAX_DIRECT_STUDIES, type QuickDeps } from "../api/_lib/quicklinks.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";
import type { CheckResult } from "../api/_lib/verify.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const rec = (pmid: string, title = `Study ${pmid}`): PubMedRecord =>
  ({ pmid, title, journal: "Nutrients", year: 2021, publicationTypes: ["Systematic Review"], abstract: "Abstract" });
const hit = (pmid: string, over: Partial<EuropePmcHit> = {}): EuropePmcHit => ({
  pmid, title: `EPMC ${pmid}`, journal: "BMJ", year: 2020, pubTypes: ["review"], cochrane: false,
  url: `https://europepmc.org/article/MED/${pmid}`, ...over,
});

test("Europe PMC: the search is written by code, PubMed records only, and odd words are dropped", () => {
  const q = europePmcQuery(["chewing", "gum", "focus", 'x") OR (1']);
  assert.equal(q, '("chewing" AND "gum" AND "focus") AND SRC:MED AND HAS_ABSTRACT:y AND LANG:eng');
  assert.throws(() => europePmcQuery(["!!"]));
});

test("Europe PMC: answers are parsed, Cochrane reviews flagged, and records without a PMID dropped", () => {
  const hits = parseEuropePmc({ resultList: { result: [
    { id: "123", source: "MED", pmid: "123", title: "Vitamin C for preventing colds.", journalTitle: "Cochrane Database Syst Rev", pubYear: "2013", pubType: "Review; Journal Article" },
    { id: "PPR1", source: "PPR", title: "A preprint", journalTitle: "", pubYear: "2024" },
    { id: "123", source: "MED", pmid: "123", title: "Duplicate" },
    { id: "456", source: "MED", title: "<i>Gum</i> and focus", journalTitle: "Appetite", pubYear: "2019" },
  ] } });
  assert.deepEqual(hits.map((h) => h.pmid), ["123", "456"]);
  assert.equal(hits[0].cochrane, true);
  assert.equal(hits[0].title, "Vitamin C for preventing colds");
  assert.equal(hits[1].title, "Gum and focus");
  assert.equal(hits[1].url, "https://europepmc.org/article/MED/456");
  assert.deepEqual(parseEuropePmc({}), []);
});

test("ClinicalTrials.gov: answers are parsed into plain trial links", () => {
  const trials = parseTrials({ studies: [
    { protocolSection: { identificationModule: { nctId: "NCT01234567", briefTitle: "Gum Chewing and Attention" }, statusModule: { overallStatus: "COMPLETED" } }, hasResults: true },
    { protocolSection: { identificationModule: { nctId: "bad", briefTitle: "x" } } },
  ] });
  assert.deepEqual(trials, [{ nctId: "NCT01234567", title: "Gum Chewing and Attention", status: "Completed", hasResults: true, url: "https://clinicaltrials.gov/study/NCT01234567" }]);
});

function fakeDeps(over: Partial<QuickDeps> = {}): QuickDeps {
  return {
    esearch: async () => ({ count: 2, pmids: ["111", "222"] }),
    efetch: async (pmids) => pmids.map((p) => rec(p, "Chewing gum and attention")),
    medlineplus: async () => [{ url: "https://medlineplus.gov/a.html", title: "Chewing gum and focus", summary: ["Gum chewing and attention."] }],
    europepmc: async () => [hit("222"), hit("333"), hit("444", { cochrane: true, journal: "Cochrane Database Syst Rev" })],
    trials: async () => [{ nctId: "NCT01234567", title: "Gum and attention trial", status: "Completed", hasResults: true, url: "https://clinicaltrials.gov/study/NCT01234567" }],
    ...over,
  };
}

test("articles come from every source, and a study PubMed already found isn't listed twice", async () => {
  const links = await findQuickLinks("Does chewing gum help you focus?", fakeDeps());
  assert.deepEqual(links.map((l) => l.source), ["MedlinePlus", "PubMed", "PubMed", "Europe PMC", "Europe PMC", "ClinicalTrials.gov"]);
  // 222 came from PubMed, so Europe PMC adds only 444 (a Cochrane review, listed first) and 333.
  assert.deepEqual(links.filter((l) => l.source === "Europe PMC").map((l) => l.url.split("/").pop()), ["444", "333"]);
  assert.match(links[3].detail ?? "", /^Cochrane review/);
  assert.match(links[5].detail ?? "", /Registered trial, Completed, results posted/);
});

test("one source failing leaves the others", async () => {
  const links = await findQuickLinks("Does chewing gum help you focus?", fakeDeps({
    europepmc: async () => { throw new Error("down"); }, trials: async () => { throw new Error("down"); },
  }));
  assert.deepEqual([...new Set(links.map((l) => l.source))], ["MedlinePlus", "PubMed"]);
});

test("the direct evidence for the AI: PubMed and Europe PMC studies as full records, Cochrane first, capped", async () => {
  let fetched: string[] = [];
  const recs = await findDirectEvidence("Does chewing gum help you focus?", fakeDeps({ efetch: async (ids) => { fetched = ids; return ids.map((p) => rec(p)); } }));
  assert.deepEqual(fetched, ["444", "111", "222", "333"]);
  assert.equal(recs.length, 4);
  const many = await findDirectEvidence("Does chewing gum help you focus?", fakeDeps({
    esearch: async () => ({ count: 30, pmids: Array.from({ length: 20 }, (_, i) => String(100 + i)) }),
    europepmc: async () => Array.from({ length: 12 }, (_, i) => hit(String(200 + i))),
    efetch: async (ids) => ids.map((p) => rec(p)),
  }));
  assert.equal(many.length, MAX_DIRECT_STUDIES);
  assert.deepEqual(await findDirectEvidence("is it true", fakeDeps()), []);
  assert.deepEqual(await findDirectEvidence("chewing gum focus", fakeDeps({ esearch: async () => { throw new Error("x"); }, europepmc: async () => { throw new Error("x"); } })), []);
});

const base = { sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES } };

test("the AI reads every study the direct search found, even ones its own search words missed", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const extra = rec("44444444", "Direct-search study");
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, summary: GOOD_SUMMARY }, log),
    findEvidence: async () => RECORDS,
    findDirect: async () => [RECORDS[0], extra],
  });
  assert.equal(d.status, "ai_draft");
  assert.ok(d.found?.includes("44444444"));
  assert.equal(d.found?.filter((p) => p === "11111111").length, 1);
  const notes = log.find((l) => l.step === "notes")!;
  assert.match(notes.prompt, /PMID 44444444/);
});

test("a retest with a fixed list of studies doesn't add direct-search studies", async () => {
  let called = false;
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, summary: GOOD_SUMMARY }),
    findEvidence: async () => RECORDS, noExtraSearch: true,
    findDirect: async () => { called = true; return [rec("44444444")]; },
  });
  assert.equal(called, false);
  assert.equal(d.found?.includes("44444444"), false);
});

test("when the AI's own search fails, the direct search's studies are still used", async () => {
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...base, summary: GOOD_SUMMARY }),
    findEvidence: async () => { throw new Error("PubMed busy"); },
    findDirect: async () => RECORDS,
    sleep: async () => {},
  });
  assert.equal(d.status, "ai_draft");
  assert.equal(d.pubmed_failed, undefined);
});

const good: Draft = {
  status: "ai_draft", category: "general_health_claim", rating: "limited",
  short: "Short walks after meals lower blood sugar a little.",
  sentences: [{ text: "Trials found lower blood sugar after meals.", pmids: ["111"] }, { text: "MedlinePlus agrees.", pmids: [], sites: ["S1"] }],
  limitations: [{ text: "Most trials were small.", pmids: ["111"] }],
  would_change: "x",
  sources: [
    { pmid: "111", title: "A trial", journal: "J", year: 2020, url: "https://pubmed.ncbi.nlm.nih.gov/111/", study_type: "Randomized trial" },
    { pmid: null, site_id: "S1", title: "Blood sugar", journal: "MedlinePlus", year: null, url: "https://medlineplus.gov/bloodsugar.html", study_type: "Health website" },
  ],
  trace: ["secret notes"], problems: [], tokens: { input: 10, output: 10 }, cost_usd: 0.01,
};
const pass: CheckResult = { pass: true, reasons: [], tokens: { input: 1, output: 1 }, cost_usd: 0.02 };

function answerDeps(over: Partial<AnswerDeps> = {}): AnswerDeps {
  return {
    enabled: async () => true, userId: "u1", isBlocked: async () => false, consentVersion: async () => CONSENT_VERSION,
    cached: async () => null, takeQuota: async () => true, draft: async () => good, verify: async () => pass,
    addSpend: async () => {}, record: async () => "rec1", saveDraft: async () => "walking-after-meals", sendToTeam: async () => {},
    ...over,
  };
}

test("with show-now on, a checked answer shows the rating, the summary and numbered sources, labeled unreviewed", async () => {
  const r = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ showNow: true }));
  assert.equal(r.body.status, "in_review");
  const a = r.body.answer as ReturnType<typeof publicAnswer> & {};
  assert.equal(a.rating, "limited");
  assert.equal(a.label, UNREVIEWED_LABEL);
  assert.deepEqual(a.sentences.map((s) => s.refs), [[1], [2]]);
  assert.deepEqual(a.sources.map((s) => s.url), ["https://pubmed.ncbi.nlm.nih.gov/111/", "https://medlineplus.gov/bloodsugar.html"]);
  // The team's private notes never reach the person.
  assert.equal(JSON.stringify(r.body).includes("secret notes"), false);
});

test("with show-now on, an answer that failed the second check, or a treatment claim, is never shown", async () => {
  const failed = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ showNow: true, verify: async () => ({ ...pass, pass: false, reasons: ["no"] }) }));
  assert.equal("answer" in failed.body, false);
  const treat = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ showNow: true, draft: async () => ({ ...good, category: "treatment_or_medication_claim" }) }));
  assert.equal("answer" in treat.body, false);
  const off = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ showNow: false }));
  assert.equal("answer" in off.body, false);
});

test("too little evidence says so plainly instead of guessing", async () => {
  const r = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ showNow: true, draft: async () => ({ ...good, status: "no_evidence" }) }));
  assert.equal(r.body.status, "sent_to_team");
  assert.equal(r.body.reason, "not_enough_evidence");
  assert.equal(r.body.message, NOT_ENOUGH_EVIDENCE);
  assert.equal("answer" in r.body, false);
  // PubMed being down isn't "too little evidence".
  const down = await runAnswer("Walking after meals lowers blood sugar", answerDeps({ draft: async () => ({ ...good, status: "no_evidence", pubmed_failed: true }) }));
  assert.equal("reason" in down.body, false);
});

test("the public article search uses the safety gate and gives no links for personal questions", async () => {
  let asked = 0;
  const links = async () => { asked++; return [{ title: "T", url: "https://medlineplus.gov/t.html", source: "MedlinePlus" as const }]; };
  assert.equal((await runSourceSearch("Chewing gum helps you focus", links)).body.status, "links");
  const personal = await runSourceSearch("Should I stop taking my antidepressant", links);
  assert.equal(personal.body.status, "advice");
  const dose = await runSourceSearch("How many mg of melatonin should I take", links);
  assert.notEqual(dose.body.status, "links");
  assert.equal(asked, 1);
});
