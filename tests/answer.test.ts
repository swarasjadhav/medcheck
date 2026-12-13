import assert from "node:assert/strict";
import { test } from "node:test";
import type { Draft } from "../api/_lib/agent.js";
import { CONSENT_VERSION, IN_REVIEW, isFinishedDraft, runAnswer, type AnswerDeps } from "../api/_lib/answer.js";
import type { CheckResult } from "../api/_lib/verify.js";

const good: Draft = {
  status: "ai_draft", category: "general_health_claim", rating: "limited",
  short: "Short walks after meals lower blood sugar a little.",
  sentences: [{ text: "Trials found lower blood sugar after meals.", pmids: ["111"] }],
  limitations: [{ text: "Most trials were small.", pmids: ["111"] }],
  would_change: "A large trial with a different result.",
  sources: [{ pmid: "111", title: "A trial", journal: "J", year: 2020, url: "https://pubmed.ncbi.nlm.nih.gov/111/", study_type: "rct" }],
  trace: ["secret notes"], problems: [], tokens: { input: 10, output: 10 }, cost_usd: 0.01,
};
const pass: CheckResult = { pass: true, reasons: [], tokens: { input: 1, output: 1 }, cost_usd: 0.02 };
const fail: CheckResult = { pass: false, reasons: ["sentence 1 not supported"], tokens: { input: 1, output: 1 }, cost_usd: 0.02 };

function deps(over: Partial<AnswerDeps> = {}) {
  const calls: string[] = [];
  const d: AnswerDeps = {
    enabled: async () => { calls.push("enabled"); return true; },
    userId: "u1",
    isBlocked: async () => { calls.push("blocked"); return false; },
    consentVersion: async () => { calls.push("consent"); return CONSENT_VERSION; },
    cached: async () => { calls.push("cached"); return null; },
    takeQuota: async () => { calls.push("quota"); return true; },
    draft: async () => { calls.push("draft"); return good; },
    verify: async () => { calls.push("verify"); return pass; },
    addSpend: async (usd) => { calls.push(`spend:${usd.toFixed(2)}`); },
    record: async () => { calls.push("record"); return "rec1"; },
    saveDraft: async () => { calls.push("saveDraft"); return "walking-after-meals"; },
    sendToTeam: async () => { calls.push("toTeam"); },
    ...over,
  };
  return { d, calls };
}

test("a checked answer runs every step in order and waits for the team, with no AI rating shown", async () => {
  const { d, calls } = deps();
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.http, 200);
  assert.equal(r.body.status, "in_review");
  assert.equal(r.body.message, IN_REVIEW);
  assert.equal(r.body.id, "rec1");
  assert.deepEqual(calls, ["enabled", "blocked", "consent", "cached", "quota", "draft", "verify", "spend:0.03", "saveDraft", "record"]);
  // Nothing the AI wrote reaches the person before a team member approves it.
  for (const key of ["rating", "short", "sentences", "limitations", "sources", "trace", "label", "credit", "sites", "added_claim_id"]) {
    assert.equal(key in r.body, false, key);
  }
  assert.doesNotMatch(JSON.stringify(r.body), /blood sugar a little|pubmed/i);
});

test("off means nothing else runs", async () => {
  const { d, calls } = deps({ enabled: async () => false });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.http, 503);
  assert.deepEqual(calls, []);
});

test("signed out, blocked and no consent stop before any AI call", async () => {
  for (const [over, http] of [[{ userId: null }, 401], [{ isBlocked: async () => true }, 403], [{ consentVersion: async () => 0 }, 403]] as const) {
    const { d, calls } = deps(over as Partial<AnswerDeps>);
    const r = await runAnswer("Walking after meals lowers blood sugar", d);
    assert.equal(r.http, http);
    assert.equal(calls.includes("draft"), false);
    assert.equal(calls.includes("quota"), false);
  }
  const { d } = deps({ consentVersion: async () => 0 });
  assert.equal((await runAnswer("x claim", d)).body.error, "consent_needed");
});

test("dose and emergency questions never reach the AI", async () => {
  for (const q of ["How many mg of melatonin should I take", "I took an overdose of pills"]) {
    const { d, calls } = deps();
    const r = await runAnswer(q, d);
    assert.notEqual(r.body.status, "in_review");
    assert.equal(calls.includes("draft"), false);
    assert.equal(calls.includes("quota"), false);
  }
});

test("the daily limit stops the AI", async () => {
  const { d, calls } = deps({ takeQuota: async () => false });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.http, 429);
  assert.equal(calls.includes("draft"), false);
});

test("a question already drafted and waiting for the team isn't paid for again", async () => {
  const { d, calls } = deps({ cached: async () => ({ id: "old", result: { ...good, check: { pass: true, reasons: [] } }, created_at: new Date(Date.now() - 100 * 86_400_000).toISOString() }) });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.status, "in_review");
  assert.equal("rating" in r.body, false);
  assert.equal(calls.includes("quota"), false);
  assert.equal(calls.includes("draft"), false);
});

test("a failed second check goes to the team and is not shown", async () => {
  const { d, calls } = deps({ verify: async () => fail });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.status, "sent_to_team");
  assert.ok(calls.includes("saveDraft"));
  assert.ok(calls.includes("toTeam"));
});

test("treatment questions are never shown, even when the check passes", async () => {
  const { d } = deps({ draft: async () => ({ ...good, category: "treatment_or_medication_claim" as Draft["category"] }) });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.status, "sent_to_team");
});

test("a draft that fails the code checks skips the checker and goes to the team", async () => {
  const { d, calls } = deps({ draft: async () => ({ ...good, status: "no_evidence" }) });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.status, "sent_to_team");
  assert.equal(calls.includes("verify"), false);
  assert.equal(calls.includes("saveDraft"), false);
});

test("only drafts that passed count as finished", () => {
  assert.equal(isFinishedDraft({ ...good, check: { pass: false, reasons: [] } }), false);
  assert.equal(isFinishedDraft({ ...good, check: { pass: true, reasons: [] } }), true);
});

test("a question the AI couldn't answer recently isn't paid for again", async () => {
  const failed = { ...good, check: { pass: false, reasons: ["no"] } };
  const recent = deps({ cached: async () => ({ id: "old", result: failed, created_at: new Date(Date.now() - 5 * 86_400_000).toISOString() }) });
  const r = await runAnswer("Walking after meals lowers blood sugar", recent.d);
  assert.equal(r.body.status, "sent_to_team");
  assert.equal(recent.calls.includes("quota"), false);
  assert.equal(recent.calls.includes("draft"), false);
  // After 30 days the AI may try again (the team may have added sources by then).
  const old = deps({ cached: async () => ({ id: "old", result: failed, created_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }) });
  await runAnswer("Walking after meals lowers blood sugar", old.d);
  assert.ok(old.calls.includes("draft"));
});

test("an answer that uses a MedlinePlus page still shows nothing until the team approves it", async () => {
  const withSite = { ...good, sources: [...good.sources!, { pmid: null, site_id: "S1", title: "Vitamin C", journal: "MedlinePlus", year: null, url: "https://medlineplus.gov/vitaminc.html", study_type: "Health website" }] };
  const { d, calls } = deps({ draft: async () => withSite });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.status, "in_review");
  assert.equal("sources" in r.body, false);
  assert.ok(calls.includes("saveDraft"));
});

test("the waiting message carries the id the claim will have, so the person can ask to be told", async () => {
  let kept: unknown = null;
  const { d } = deps({ record: async (_c, _n, stored) => { kept = stored.team_claim_id; return "rec1"; } });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal(r.body.claim_id, "walking-after-meals");
  assert.equal(kept, "walking-after-meals");
  // Asking again later gives the same id from the private record, with no new AI call.
  const again = deps({ cached: async () => ({ id: "rec1", result: { ...good, check: { pass: true, reasons: [] }, team_claim_id: "walking-after-meals" }, created_at: new Date().toISOString() }) });
  const r2 = await runAnswer("Walking after meals lowers blood sugar", again.d);
  assert.equal(r2.body.claim_id, "walking-after-meals");
  assert.equal(again.calls.includes("draft"), false);
});

test("an id that isn't a plain claim id is never sent back", async () => {
  const { d } = deps({ saveDraft: async () => "<script>" });
  const r = await runAnswer("Walking after meals lowers blood sugar", d);
  assert.equal("claim_id" in r.body, false);
});
