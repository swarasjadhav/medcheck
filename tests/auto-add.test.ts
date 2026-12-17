// Claims people search or submit are added to MedCheck at once when they pass every check, and the
// AI never picks search words. No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, type Draft } from "../api/_lib/agent.js";
import { ADDED, CONSENT_VERSION, runAnswer, type AnswerDeps } from "../api/_lib/answer.js";
import { ADDED_SUBMISSION, checkSubmission, precheck, type SubmissionDeps } from "../api/_lib/submission.js";
import type { CheckResult } from "../api/_lib/verify.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const good: Draft = {
  status: "ai_draft", category: "general_health_claim", rating: "limited",
  short: "Short walks after meals lower blood sugar a little.",
  sentences: [{ text: "Trials found lower blood sugar after meals.", pmids: ["111"] }],
  limitations: [], would_change: "x",
  sources: [{ pmid: "111", title: "A trial", journal: "J", year: 2020, url: "https://pubmed.ncbi.nlm.nih.gov/111/", study_type: "Randomized trial" }],
  tokens: { input: 1, output: 1 }, cost_usd: 0.01,
};
const pass: CheckResult = { pass: true, reasons: [], tokens: { input: 1, output: 1 }, cost_usd: 0.01 };
const deps = (over: Partial<AnswerDeps> = {}): AnswerDeps => ({
  enabled: async () => true, userId: "u1", isBlocked: async () => false, consentVersion: async () => CONSENT_VERSION,
  cached: async () => null, takeQuota: async () => true, draft: async () => good, verify: async () => pass,
  addSpend: async () => {}, record: async () => "rec1", saveDraft: async () => ({ claimId: "walking-after-meals", published: true }),
  sendToTeam: async () => {}, ...over,
});

test("a searched claim that passed every check and was published comes back as added, with its summary and rating", async () => {
  const r = await runAnswer("Walking after meals lowers blood sugar", deps());
  assert.equal(r.body.status, "added");
  assert.equal(r.body.message, ADDED);
  assert.equal(r.body.claim_id, "walking-after-meals");
  assert.equal((r.body.answer as { rating: string }).rating, "limited");
});

test("not published (switch off, database refused, or the check failed) means it waits for the team as before", async () => {
  const off = await runAnswer("Walking after meals lowers blood sugar", deps({ saveDraft: async () => ({ claimId: "walking-after-meals", published: false }) }));
  assert.equal(off.body.status, "in_review");
  const failed = await runAnswer("Walking after meals lowers blood sugar", deps({ verify: async () => ({ ...pass, pass: false, reasons: ["no"] }) }));
  assert.equal(failed.body.status, "sent_to_team");
});

const sub = () => {
  const r = precheck({ claim: "Sugar makes kids hyperactive", url: "https://www.cdc.gov/sugar/kids.html", rating: "contradicts",
    summary: "The CDC page says studies have not found that sugar makes children hyperactive, even in kids whose parents think it does." });
  if (!r.ok) throw new Error("bad fixture");
  return r.sub;
};
const page = `<html><body><main><p>${"Studies have not found that sugar makes children hyperactive, even when parents believe it does. ".repeat(5)}</p></main></body></html>`;
const subDeps = (published: boolean): SubmissionDeps => ({
  gen: async () => ({ text: JSON.stringify({ page_is_about_claim: true, sentences: [{ text: "Studies have not found it.", said_on_page: true }] }), finishReason: "STOP", blockReason: null, web: [], usage: { input_tokens: 1, output_tokens: 1 } }),
  readPage: async () => page,
  draft: async () => ({ ...good, rating: "contradicts" }),
  verify: async () => pass as never,
  save: async () => ({ claimId: "sugar-makes-kids-hyperactive", published }),
});

test("a submitted claim with its source is added to MedCheck when it passes every check", async () => {
  const r = await checkSubmission(sub(), subDeps(true));
  assert.equal(r.status, "added");
  assert.equal(r.message, ADDED_SUBMISSION);
  const waiting = await checkSubmission(sub(), subDeps(false));
  assert.equal(waiting.status, "in_review");
});

test("with code-only search, the AI is never asked for search words: studies come only from the code's search", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  let aiSearch = false;
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, notes: { studies: SUPPORTING_NOTES }, summary: GOOD_SUMMARY }, log),
    findEvidence: async () => { aiSearch = true; return []; },
    findDirect: async () => RECORDS,
    codeSearchOnly: true,
  });
  assert.equal(d.status, "ai_draft");
  assert.equal(aiSearch, false);
  assert.equal(log.some((l) => l.step === "words"), false);
  assert.deepEqual(d.found, RECORDS.map((r) => r.pmid));
});
