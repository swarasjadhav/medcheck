import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { _setEuropePmcFetch, searchEuropePmcWide } from "../api/_lib/europepmc.js";
import { _setRetrySleep } from "../api/_lib/retry.js";
import { NEEDED, fit, scoreRetrieval, scoreVerdicts, type Benchmark, type RetrievalRow, type VerdictRow } from "../api/_lib/benchmark.js";

const bench = JSON.parse(readFileSync("benchmark/claims.json", "utf8")) as Benchmark;

test("the benchmark holds 100 different claims in the planned mix", () => {
  assert.equal(new Set(bench.claims.map((c) => c.claim)).size, 100);
  for (const [category, n] of Object.entries(NEEDED)) assert.equal(bench.claims.filter((c) => c.category === category).length, n, category);
  assert.ok(bench.claims.every((c) => c.must_find.every((m) => /^\d+$/.test(m.pmid) && m.title)));
});

test("the held-out sets don't repeat a claim or a paper, and nobody has marked them reviewed", () => {
  const sets = ["claims", "held-out-2", "held-out-3"].map((n) => JSON.parse(readFileSync(`benchmark/${n}.json`, "utf8")) as Benchmark);
  const claims = sets.flatMap((s) => s.claims.map((c) => c.claim)), papers = sets.flatMap((s) => s.claims.flatMap((c) => c.must_find.map((m) => m.pmid)));
  assert.equal(new Set(claims).size, claims.length);
  assert.equal(new Set(papers).size, papers.length);
  assert.ok(sets.slice(1).every((s) => s.claims.every((c) => c.held_out && c.must_find.length > 0)));
});

const row = (over: Partial<RetrievalRow>): RetrievalRow => ({ claim: "a", category: "supported", complete: true, seconds: 2, discovered: 9, screened: 9, relevant: 5, read: 5, must_find: [], retracted_read: [], databases: [], top: [], ...over });
test("a known paper counts as missed with the step that lost it, and an outage isn't a miss", () => {
  const m = { pmid: "1", title: "t", found: true, relevant: true, read: false };
  const s = scoreRetrieval([row({ must_find: [m, { ...m, pmid: "2", read: true }] }), row({ claim: "b", complete: false, must_find: [{ ...m, found: false }] })]);
  assert.deepEqual([s.references, s.references_found, s.references_read], [2, 2, 1]);
  assert.equal(s.missed[0].step, "ranked too low");
  assert.deepEqual(s.incomplete, ["b"]);
});

const v = (over: Partial<VerdictRow>): VerdictRow => ({ claim: "a", category: "supported", status: "ai_draft", verdict: "supported", confidence: "high", checker_passed: true, checker_reasons: [], invented_citations: [], cost_usd: 0, ...over });
test("a verdict the wrong way round is told apart from one that is only too careful", () => {
  assert.equal(fit(v({})), "fits");
  assert.equal(fit(v({ verdict: "insufficient" })), "off");
  assert.equal(fit(v({ verdict: "contradicted" })), "reversed");
  assert.equal(fit(v({ category: "exaggerated" })), "reversed");
  assert.equal(fit(v({ verdict: null })), "no verdict");
  const s = scoreVerdicts([v({}), v({ claim: "b", verdict: "contradicted", invented_citations: ["9"] })]);
  assert.deepEqual([s.fits, s.reversed, s.high_confidence_but_wrong, s.invented_citations], [1, ["b"], ["b"], ["9"]]);
});

test("a busy database is asked again, longer apart each time, but not after a bad query", async () => {
  const waits: number[] = [];
  _setRetrySleep(async (ms) => { waits.push(ms); });
  const good = () => Response.json({ hitCount: 0, resultList: { result: [] } });
  const answers = async (first: () => Response) => {
    let calls = 0;
    _setEuropePmcFetch(async () => (++calls === 1 ? first() : good()));
    const ok = await searchEuropePmcWide("x", 10).then(() => true, () => false);
    return [ok, calls];
  };
  assert.deepEqual(await answers(() => { throw new TypeError("fetch failed"); }), [true, 2]);
  assert.deepEqual(await answers(() => new Response("", { status: 503 })), [true, 2]);
  assert.deepEqual(await answers(() => new Response("", { status: 400 })), [false, 1]);
  assert.deepEqual(await answers(() => { throw Object.assign(new Error("slow"), { name: "TimeoutError" }); }), [false, 1]);
  waits.length = 0;
  let calls = 0;
  _setEuropePmcFetch(async () => { calls++; return new Response("", { status: 503 }); });
  await assert.rejects(searchEuropePmcWide("x", 10));
  assert.equal(calls, 5);
  assert.deepEqual(waits, [...waits].sort((a, b) => a - b));
});
