// The words on the research record, and notes about followed claims. No network calls.
import assert from "node:assert/strict";
import { test } from "node:test";
const view = (await import("../src/lib/research-view.js")) as unknown as Record<string, (...a: unknown[]) => any>;
const updates = (await import("../src/lib/claim-updates.js")) as unknown as Record<string, (...a: unknown[]) => any>;

test("a database that failed says so and why, and never shows zero results", () => {
  const [ok, part, bad] = view.databaseLines([{ name: "PubMed", status: "ok", found: 1200 }, { name: "Europe PMC", status: "partial", problem: "timeout", found: 3 }, { name: "MedlinePlus", status: "failed", problem: "rate_limited", found: 0 }]);
  assert.equal(ok.text, "searched, 1,200 records found");
  assert.match(part.text, /only some searches \(it took too long\)/);
  assert.equal(bad.text, "not searched: it was too busy");
});

test("only numbers the record has are shown", () => {
  assert.deepEqual(view.coverageLines({ screened: 5, over_limit: 0 }).map((x: { value: string }) => x.value), ["5"]);
  assert.deepEqual(view.coverageLines(undefined), []);
});

const best = (kind: string) => ({ kind, read: true });
const record = { coverage: { discovered: 200, duplicates: 40, screened: 150, relevant: 60, read: 4, full_text: 0, over_limit: 10, left_out: [{ reason: "Retracted: the journal withdrew it", count: 1 }] }, papers: [best("Lab study"), best("Animal study"), best("Randomized trial"), best("Study"), { kind: "Meta-analysis", read: false }] };

test("the X-Ray draws only what the record has, and never a verdict for an unrated claim", () => {
  assert.deepEqual(view.searchPath(record).map((x: { count: number; share: number }) => [x.count, x.share]), [[200, 1], [150, 0.75], [60, 0.3], [4, 0.02]]);
  assert.equal(view.searchPath(record, { counts: { counted: 3 } }).at(-1).label, "Counted toward the verdict");
  for (const none of [undefined, {}, { coverage: {} }, { coverage: { discovered: 0, screened: 0 } }]) assert.deepEqual(view.searchPath(none), []);
  assert.deepEqual(view.kindsOfPapers(record.papers).map((k: { id: string; count: number }) => [k.id, k.count]), [["trials", 1], ["lab", 2], ["other", 1]]);
  assert.deepEqual(view.kindsOfPapers(undefined), []);
  assert.deepEqual(view.findingsOf(null), []);
  assert.deepEqual(view.findingsOf({ counts: { counted: 4, supports: 3, against: 0, mixed: 1, unclear: 0 } }).map((x: { id: string; share: number }) => [x.id, x.share]), [["supports", 0.75], ["mixed", 0.25]]);
});

test("the X-Ray says what a search can't tell you", () => {
  const lines = view.searchLimits(record).join(" ");
  for (const words of [/no rating and no confidence/, /2 of the 4 best matches are lab or animal/, /None of the best matches is a review/, /abstract/, /10 more records were/, /1 retracted paper was/]) assert.match(lines, words);
  assert.doesNotMatch(view.searchLimits(record, true).join(" "), /no rating/);
  assert.deepEqual(view.searchLimits(undefined), []);
});

test("a search that didn't finish shows no numbers, only that it didn't finish", () => {
  const cut = { ...record, complete: false };
  assert.deepEqual(view.searchPath(cut), []);
  assert.equal(view.searchLimits(cut).length, 1);
  assert.match(view.searchLimits(cut)[0], /didn't finish/);
});

test("how the question was read leaves out plurals the search adds by itself", () => {
  assert.deepEqual(view.readAs([["coffee", "coffees"], ["stain", "stains", "discoloration"]]), [{ name: "coffee", others: [] }, { name: "stain", others: ["discoloration"] }]);
  assert.deepEqual(view.readAs(undefined), []);
});

test("papers are grouped as counted, disagreeing, background and left out", () => {
  const p = (key: string, o: object) => ({ key, read: true, role: "direct", ...o });
  const g = view.groupPapers([p("a", {}), p("b", { conflicting: true }), p("c", { role: "context" }), p("d", { read: false, excluded: "x" })], true);
  assert.deepEqual(g.map((x: { id: string; list: { key: string }[] }) => [x.id, x.list[0].key]), [["direct", "a"], ["conflicting", "b"], ["context", "c"], ["out", "d"]]);
});

test("a followed claim is news only when it's reviewed again after being seen", () => {
  const t = (over = {}) => ({ id: "a", verdict: "limited", publishedAt: "2026-12-01T00:00:00Z", ...over });
  const store = new Map<string, string>(), storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  assert.deepEqual(updates.updatedClaims([t()], ["a"], {}), []);
  const seen = updates.markSeen([t()], storage);
  assert.deepEqual(updates.updatedClaims([t()], ["a"], seen), []);
  const [n] = updates.updatedClaims([t({ publishedAt: "2026-12-20T00:00:00Z", verdict: "strong" })], ["a"], updates.readSeen(storage));
  assert.equal(n.ratingChanged, true);
  assert.deepEqual(updates.updatedClaims([t({ publishedAt: "2026-12-20T00:00:00Z" })], [], seen), []);
});

test("a search that matched more than we take says so", () => {
  const cut = { databases: [{ name: "PubMed", status: "ok", found: 372, cut_off: true }], coverage: { read: 1, full_text: 1 }, papers: [] };
  assert.match(view.databaseLines(cut.databases)[0].text, /372 records taken. More matched/);
  assert.match(view.searchLimits(cut, true).join(" "), /more records than we take/);
  assert.equal(view.queryCount({ found: 100, matched: 464 }), "464 records matched, closest 100 taken");
  assert.equal(view.queryCount({ found: 9, matched: 9 }), "9 found");
  assert.equal(view.queryCount({ found: 9 }), "9 found");
  assert.equal(view.queryCount({ found: null }), "didn't work");
});
