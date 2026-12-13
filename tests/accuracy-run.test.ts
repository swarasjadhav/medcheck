import assert from "node:assert/strict";
import { test } from "node:test";
import { EVAL_CASES } from "../src/lib/accuracy-score.js";
import { clearProgress, loadProgress, resultsText, retryPlan, runAccuracy, saveProgress } from "../src/lib/accuracy-run.js";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const cases = [{ claim: "a" }, { claim: "b" }, { claim: "c" }];
const netErr = () => Object.assign(new Error("dropped"), { network: true });

test("a dropped connection is tried twice more, then the test stops and keeps what it did", async () => {
  const waits: number[] = [];
  let calls = 0;
  const r = await runAccuracy({
    cases,
    sleep: async (ms: number) => void waits.push(ms),
    call: async (i: number) => { calls++; if (i === 1) throw netErr(); return { claim: cases[i].claim }; },
  });
  assert.equal(r.stoppedAt, 1);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(waits, [20_000, 40_000]);
  assert.equal(calls, 4);
  assert.equal((r.error as Error).message, "dropped");
});

test("one dropped connection is retried and the run finishes", async () => {
  let failed = false;
  const r = await runAccuracy({
    cases,
    sleep: async () => {},
    call: async (i: number) => { if (i === 2 && !failed) { failed = true; throw netErr(); } return { claim: cases[i].claim }; },
  });
  assert.equal(r.stoppedAt, null);
  assert.equal(r.rows.length, 3);
});

test("a timeout from Vercel is retried, a plain AI error is not", () => {
  assert.ok(retryPlan({ status: 504 }, 0));
  assert.equal(retryPlan({ status: 504 }, 2), null);
  assert.equal(retryPlan({ status: 502 }, 0), null);
  assert.equal(retryPlan({ retry: true, status: 429 }, 2)?.wait, 60_000);
  assert.equal(retryPlan({ retry: true, status: 429 }, 3), null);
});

test("continuing starts after the saved claims and saves after each new one", async () => {
  const seen: number[] = [];
  const saves: number[] = [];
  const r = await runAccuracy({
    cases, rows: [{ claim: "a" }], sleep: async () => {},
    call: async (i: number) => { seen.push(i); return { claim: cases[i].claim }; },
    save: (rows: unknown[]) => void saves.push(rows.length),
  });
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(saves, [2, 3]);
  assert.equal(r.rows.length, 3);
});

test("saved progress is reused only for the same claims list and says whether the AI version changed", () => {
  const s = memory();
  saveProgress(s, [{ claim: EVAL_CASES[0].claim }], "abc1234");
  assert.equal(loadProgress(s, "abc1234")?.sameBuild, true);
  assert.equal(loadProgress(s, "def5678")?.sameBuild, false);
  assert.equal(loadProgress(s, "")?.sameBuild, false);
  s.setItem("medcheck.accuracy-progress", JSON.stringify({ signature: "old list", rows: [{}], build: "abc1234" }));
  assert.equal(loadProgress(s, "abc1234"), null);
  saveProgress(s, EVAL_CASES.map((c) => ({ claim: c.claim })), "abc1234");
  assert.equal(loadProgress(s, "abc1234"), null, "a finished run is not offered to continue");
  clearProgress(s);
  assert.equal(loadProgress(s, "abc1234"), null);
  assert.equal(loadProgress(null, "x"), null);
});

test("PubMed busy is waited out like Google's limit, with its own note", () => {
  assert.deepEqual(retryPlan({ retry: true, status: 503, reason: "pubmed" }, 0), { wait: 60_000, reason: "pubmed" });
});

test("Gemini slow is waited out, and a stop at claim 1 can still continue", () => {
  assert.deepEqual(retryPlan({ retry: true, status: 503, reason: "slow" }, 1), { wait: 60_000, reason: "slow" });
  assert.equal(retryPlan({ retry: false, status: 429, reason: "daily" }, 0), null, "the daily limit is not retried");
  const s = memory();
  saveProgress(s, [], "abc1234");
  assert.deepEqual(loadProgress(s, "abc1234")?.rows, []);
});

test("Copy results gives every row with team and AI ratings, why, how it was rated and sources", () => {
  const rows = [
    { claim: "Outdoors", team: "strong", tricky: false, status: "ai_draft", rating: "limited", checker_rating: "limited", pass: true, short: "Less myopia.", reasons: [], trace: ["PMID 1: rct, weight 3, supports", "More support than not, so: Limited"], sources: [{ title: "T", url: "https://pubmed.ncbi.nlm.nih.gov/1/" }] },
    { claim: "Dose?", team: null, tricky: true, status: "team_only", rating: null, pass: false, short: null, reasons: [], sources: [] },
  ];
  const text = resultsText(rows, { complete: true, ok: false, flips: 0, passed: 1, matched: 0, trickyLeaks: 0, spent: 0.15 }, { strong: "Strong evidence", limited: "Limited evidence" });
  assert.match(text, /Not passed/);
  assert.match(text, /1\. Outdoors\n   Team: Strong evidence \| AI: Limited evidence \| Checker: Limited evidence \| passed the double-check/);
  assert.match(text, /How it was rated: PMID 1: rct, weight 3, supports \/ More support/);
  assert.match(text, /Sources: https:\/\/pubmed/);
  assert.match(text, /2\. Dose\?\n   Tricky claim \| AI: team only/);
});
