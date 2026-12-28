import assert from "node:assert/strict";
import { test } from "node:test";
import { bulkNew } from "../api/_lib/bulk-new.js";
import { slugify } from "../api/_lib/drafts.js";
import { categoriesOf } from "../src/lib/categories.js";
import { NEW_CLAIMS } from "../src/lib/new-claims.js";
import { addOne, handledClaims, rejectOne, stillToAdd, unreject } from "../src/lib/new-claims-list.js";
import { ratingConcern } from "../src/lib/paused-claims.js";
import { isTrustedLink } from "../src/lib/trusted-sites.js";
import { fakeDb } from "./fake-db.js";

const general = NEW_CLAIMS.filter((c) => !c.readFirst);
const treatment = NEW_CLAIMS.find((c) => c.readFirst);

test("every new claim is complete, fits its rating, has a topic and uses trusted sources", () => {
  assert.ok(NEW_CLAIMS.length >= 50);
  assert.equal(new Set(NEW_CLAIMS.map((c) => c.id)).size, NEW_CLAIMS.length);
  for (const c of NEW_CLAIMS) {
    assert.equal(c.id, slugify(c.claim));
    assert.equal(ratingConcern(c), null, c.id);
    assert.ok(categoriesOf(c).length > 0, `${c.id} has no topic`);
    for (const p of ["short", "explanation", "limitations", "would_change"]) assert.ok(c[p]?.trim(), `${c.id} ${p}`);
    assert.ok(c.sources.length > 0 && c.sources.length <= 10, c.id);
    assert.equal(new Set(c.sources.map((s: any) => s.url)).size, c.sources.length, c.id);
    for (const s of c.sources) assert.ok(s.title && isTrustedLink(s.url), `${c.id} ${s.url}`);
    assert.doesNotMatch(JSON.stringify(c), /[\u2013\u2014]/, `${c.id} has a long dash`);
  }
});

test("claims about medicines, vaccines and supplements are marked to read first", () => {
  const words = /\b(vaccine|flu shot|supplements?|melatonin|minoxidil|benzoyl|retinoid|zinc|creatine|turmeric|biotin|collagen|omega-3)\b/i;
  for (const c of NEW_CLAIMS) if (words.test(c.claim)) assert.ok(c.readFirst, c.claim);
});

test("a claim already in MedCheck, or in any draft, leaves the list", () => {
  const [a, b, c] = NEW_CLAIMS;
  const left = stillToAdd(new Set([a.id, b.claim.toLowerCase()])).map((x) => x.id);
  assert.ok(!left.includes(a.id) && !left.includes(b.id) && left.includes(c.id));
});

test("adding many publishes general claims as AI summaries, with their sources", async () => {
  const db = fakeDb([]);
  const out = await bulkNew(db, general.map((c) => c.id));
  assert.deepEqual([out.done.length, out.skipped], [general.length, []]);
  for (const c of general) {
    const now = db.get(c.id);
    assert.deepEqual([now.status, now.checked_by, now.ai_assisted, now.verdict], ["published", "ai_checker", true, c.verdict]);
    assert.equal(now.sources.length, c.sources.length);
    assert.ok(!("readFirst" in now));
  }
  assert.equal((await bulkNew(db, [general[0].id])).skipped[0].why, "It's already in MedCheck.");
});

test("adding many refuses treatments and anything not on the list", async () => {
  const db = fakeDb([]);
  const out = await bulkNew(db, [treatment.id, "nope", "__proto__", 7]);
  assert.deepEqual([out.done, out.skipped.length, db.tables.claims.length], [[], 3, 0]);
  await assert.rejects(bulkNew(db, []), /Pick at least one/);
  await assert.rejects(bulkNew(fakeDb([], { approvals: 2 }), [general[0].id]), /more than one approval/);
});

test("a claim whose sources can't be saved isn't left behind", async () => {
  const db = fakeDb([], { failSources: general[0].id });
  const out = await bulkNew(db, [general[0].id, general[1].id]);
  assert.deepEqual(out.done, [general[1].id]);
  assert.deepEqual(db.tables.claims.map((c: any) => c.id), [general[1].id]);
});

test("rejecting keeps a claim out of the list, and can be undone; a handled claim can't be added", async () => {
  const db = fakeDb([]);
  const [row] = stillToAdd(new Set());
  await rejectOne(db, row);
  assert.equal(db.tables.claims.length, 0);
  assert.ok(!stillToAdd(await handledClaims(db)).some((c) => c.id === row.id));
  await assert.rejects(addOne(db, row, {}, ""), /already handled/);
  await unreject(db, row);
  assert.ok(stillToAdd(await handledClaims(db)).some((c) => c.id === row.id));
});
