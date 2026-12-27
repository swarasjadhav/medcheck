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
