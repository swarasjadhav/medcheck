import assert from "node:assert/strict";
import { test } from "node:test";
import { bulkFix } from "../api/_lib/bulk-fix.js";
import { ORIGINALS } from "../api/_lib/paused-originals.js";
import { approveMany, bulkLists, fingerprint, fixedParts, suggestionFor, undoApproveMany } from "../src/lib/bulk-approve.js";
import { ratingConcern } from "../src/lib/paused-claims.js";
import { SUGGESTIONS } from "../src/lib/paused-suggestions.js";
import { isTrustedLink } from "../src/lib/trusted-sites.js";

const withPositions = (sources: any[]) => sources.map((s, position) => ({ ...s, position }));
/** The 38 claims the fix button covers, as they are in the database. */
const pausedRows = () => Object.entries(ORIGINALS).map(([id, c]) => ({ id, ...c, sources: withPositions(c.sources), status: "paused", checked_by: "ai_checker", revision: 1 }));

/** A small in-memory stand-in for the parts of Supabase the bulk code uses. */
function fakeDb(claims: any[], { approvals = 1, drafts = [] as any[], failSources = "" } = {}) {
  const tables: Record<string, any[]> = {
    claims: claims.map(({ sources: _s, ...c }) => ({ ...c })), claim_drafts: drafts, review_settings: [{ required_approvals: approvals }],
    sources: claims.flatMap((c) => (c.sources ?? []).map((s: any) => ({ ...s, claim_id: c.id }))),
  };
  let fails = failSources ? 1 : 0;
  const from = (name: string) => {
    const tests: ((r: any) => boolean)[] = [];
    let op = "select", value: any;
    const run = () => {
      const hit = tables[name].filter((r) => tests.every((t) => t(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, value));
      if (op === "delete") tables[name] = tables[name].filter((r) => !hit.includes(r));
      if (op === "insert") {
        if (name === "sources" && fails && value[0].claim_id === failSources) { fails--; return { data: null, error: new Error("network") }; }
        tables[name].push(...value.map((v: any) => ({ ...v })));
      }
      return { data: hit.map((r) => (name === "claims" ? { ...r, sources: tables.sources.filter((s) => s.claim_id === r.id) } : r)) as any[], error: null };
    };
    const q: any = {
      select: () => q, limit: () => q,
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      update: (v: any) => { op = "update"; value = v; return q; }, delete: () => { op = "delete"; return q; }, insert: (v: any) => { op = "insert"; value = v; return q; },
      maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
      then: (done: any) => done(run()),
    };
    return q;
  };
  const get = (id: string) => ({ ...tables.claims.find((c) => c.id === id), sources: tables.sources.filter((s) => s.claim_id === id) });
  return { from, get, tables } as any;
}

test("the suggestions cover what the checklist says, and judgment calls are left out", () => {
  const all = Object.values(SUGGESTIONS);
  const count = (k: string, judge: boolean) => all.filter((s) => s.do === k && Boolean(s.judge) === judge).length;
  assert.deepEqual([count("approve", false), count("fix", false), count("fix", true), count("reject", false)], [60, 38, 11, 23]);
  assert.equal(bulkLists(pausedRows()).fix.length, 38);
});

test("every fix leaves a complete claim whose rating fits, with trusted sources", () => {
  for (const row of pausedRows()) {
    const after: any = fixedParts(row, suggestionFor(row));
    assert.equal(ratingConcern({ claim: row.claim, ...after }), null, row.id);
    for (const p of ["short", "explanation", "limitations", "would_change"]) assert.ok(after[p], `${row.id} ${p}`);
    assert.ok(after.sources.length > 0 && after.sources.length <= Math.max(10, row.sources.length), row.id);
    assert.equal(new Set(after.sources.map((s: any) => s.url)).size, after.sources.length, row.id);
    for (const s of SUGGESTIONS[row.id].add ?? []) assert.ok(isTrustedLink(s.url), s.url);
    for (const url of SUGGESTIONS[row.id].remove ?? []) assert.ok(row.sources.some((s) => s.url === url), url);
  }
});

test("a claim that changed, isn't paused or was checked by the team is never in a bulk list", () => {
  const [row] = pausedRows();
  for (const change of [{ short: "edited" }, { status: "published" }, { status: "retired" }, { checked_by: "team" }]) {
    assert.equal(bulkLists([{ ...row, ...change }]).fix.length, 0, JSON.stringify(change));
  }
});

test("fixing many publishes them as AI summaries, and undo puts back the exact old text", async () => {
  const rows = pausedRows();
  const db = fakeDb(rows);
  const ids = rows.map((r) => r.id);
  const out = await bulkFix(db, ids);
  assert.deepEqual([out.done.length, out.skipped], [38, []]);
  for (const row of rows) {
    const now = db.get(row.id);
    assert.deepEqual([now.status, now.checked_by], ["published", "ai_checker"], row.id);
    assert.equal(now.verdict, SUGGESTIONS[row.id].edits.verdict ?? row.verdict);
  }
  const back = await bulkFix(db, ids, true);
  assert.deepEqual([back.done.length, back.skipped], [38, []]);
  for (const row of rows) {
    const now = db.get(row.id);
    assert.equal(now.status, "paused");
    assert.equal(fingerprint(now), fingerprint(row), row.id);
  }
});

test("claims that can't be fixed are skipped, and nothing about them changes", async () => {
  const [a, b, c] = pausedRows();
  const judged = Object.keys(SUGGESTIONS).find((id) => SUGGESTIONS[id].judge)!;
  const db = fakeDb([a, { ...b, short: "someone edited this" }, c], { drafts: [{ id: "d", claim_id: c.id, status: "in_review" }] });
  const out = await bulkFix(db, [a.id, b.id, c.id, judged, "nope", "__proto__"]);
  assert.deepEqual(out.done, [a.id]);
  assert.equal(out.skipped.length, 5);
  assert.equal(db.get(b.id).short, "someone edited this");
  assert.equal(fingerprint(db.get(c.id)), fingerprint(c));
});

test("a failed save leaves the claim paused with its old text", async () => {
  const [a] = pausedRows();
  const db = fakeDb([a], { failSources: a.id });
  const out = await bulkFix(db, [a.id]);
  assert.equal(out.done.length, 0);
  assert.equal(db.get(a.id).status, "paused");
  assert.equal(fingerprint(db.get(a.id)), fingerprint(a));
});

test("undo leaves alone a claim the team has edited since", async () => {
  const [a] = pausedRows();
  const db = fakeDb([a]);
  await bulkFix(db, [a.id]);
  db.tables.claims[0].short = "the team's own words";
  assert.equal((await bulkFix(db, [a.id], true)).done.length, 0);
  assert.equal(db.get(a.id).status, "published");
});

test("approving many changes only paused AI claims, and undo takes those out again", async () => {
  const db = fakeDb([{ id: "a", status: "paused", checked_by: "ai_checker" }, { id: "b", status: "retired", checked_by: "ai_checker" }, { id: "c", status: "paused", checked_by: "ai_checker" }]);
  assert.deepEqual(await approveMany(db, ["a", "b"]), ["a"]);
  assert.deepEqual(db.tables.claims.map((c: any) => c.status), ["published", "retired", "paused"]);
  assert.deepEqual(await undoApproveMany(db, ["a"]), ["a"]);
  assert.equal(db.get("a").status, "paused");
});

test("neither button works when the team asks for more than one approval", async () => {
  const [a] = pausedRows();
  await assert.rejects(approveMany(fakeDb([a], { approvals: 2 }), [a.id]), /more than one approval/);
  await assert.rejects(bulkFix(fakeDb([a], { approvals: 2 }), [a.id]), /more than one approval/);
});
