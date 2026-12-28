import assert from "node:assert/strict";
import { test } from "node:test";
import { draftContent, putBack, ratingConcern, sortPaused } from "../src/lib/paused-claims.js";

// Real paused claims, word for word.
const sugary = { id: "sugary", claim: "Drinking sugary drinks raises the risk of type 2 diabetes", verdict: "contradicts", short: "Multiple reviews and studies found that higher consumption of sugar sweetened beverages is linked to an increased risk of type 2 diabetes." };
const helmet = { id: "helmet", claim: "Wearing a bike helmet prevents serious head injuries", verdict: "unclear", short: "Studies have found a link between wearing bicycle helmets and a reduction in the risk of serious head injuries during crashes." };
const vaccines = { id: "vaccines", claim: "Vaccines overload a child's immune system", verdict: "unclear", short: "There is no scientific evidence that childhood vaccines overload the immune system." };
const cranberry = { id: "cranberry", claim: "Drinking cranberry juice prevents urinary tract infections", verdict: "limited", short: "Research on whether cranberry juice prevents urinary tract infections has shown mixed results, and its effectiveness remains uncertain." };
const milk = { id: "milk", claim: "Drinking milk makes your bones stronger", verdict: "unclear", short: "It is not clear if drinking milk makes bones stronger because scientific evidence is mixed and varies across different populations." };
const stretching = { id: "stretching", claim: "Stretching before exercise prevents injuries", verdict: "contradicts", short: "Research consistently shows that stretching before exercise does not prevent injuries." };
const depressed = { id: "depressed", claim: "Children do not get depressed", verdict: "contradicts", short: "Clinical practice guidelines and research studies show that children and adolescents can experience major and persistent depressive disorders." };

test("paused claims whose rating disagrees with their own summary are flagged", () => {
  for (const c of [sugary, helmet, vaccines, cranberry]) assert.ok(ratingConcern(c), c.claim);
  for (const c of [milk, stretching, depressed]) assert.equal(ratingConcern(c), null, c.claim);
});

test("fixing the rating clears the warning", () => {
  assert.equal(ratingConcern({ ...sugary, verdict: "limited" }), null);
  assert.equal(ratingConcern({ ...vaccines, verdict: "contradicts" }), null);
});

test("every paused claim lands in exactly one pile", () => {
  const p = sortPaused([sugary, milk, stretching]);
  assert.deepEqual([p.mismatch, p.unclear, p.other].map((l) => l.map((c: { id: string }) => c.id)), [["sugary"], ["milk"], ["stretching"]]);
});

const row = { ...stretching, aliases: ["a"], explanation: "e", limitations: "l", would_change: "w", caution: null,
  sources: [{ position: 1, title: "B", url: "b" }, { position: 0, title: "A", url: "a", pmid: "1", year: 2020 }] };

test("a draft keeps the claim, its edits and its sources in order", () => {
  const c = draftContent(row, { verdict: "limited" });
  assert.equal(c.verdict, "limited");
  assert.equal(c.explanation, "e");
  assert.deepEqual(c.sources.map((s: { title: string }) => s.title), ["A", "B"]);
});

/** A stand-in for Supabase that records what was written. */
function fakeDb({ status = "paused", open = [] as object[], publishError = "" } = {}) {
  const log: string[] = [];
  const from = (table: string) => {
    const q: any = {
      select: () => q, eq: () => q, in: () => q,
      limit: async () => ({ data: open }), maybeSingle: async () => ({ data: { status } }), single: async () => ({ data: { id: "d1" } }),
      insert: (v: any) => { log.push(`${table}:${v.decision || v.status}`); return q; },
      then: (done: any) => done({ data: null, error: null }),
    };
    return q;
  };
  return { log, from, rpc: async (name: string) => { log.push(name); return publishError ? { error: new Error(publishError) } : { data: "x" }; } };
}

test("approving goes through a draft, an approval and the database's own check", async () => {
  const db = fakeDb();
  assert.equal((await putBack(db, row, {}, "")).published, true);
  assert.deepEqual(db.log, ["claim_drafts:in_review", "draft_reviews:approve", "publish_draft"]);
});

test("nothing is written when someone already handled the claim or a draft is waiting", async () => {
  const gone = fakeDb({ status: "published" });
  await assert.rejects(putBack(gone, row, {}, ""), /already handled/);
  const waiting = fakeDb({ open: [{ id: "d0" }] });
  assert.equal((await putBack(waiting, row, {}, "")).published, false);
  assert.deepEqual([...gone.log, ...waiting.log], []);
});

test("when more approvals are needed, it says the draft is waiting", async () => {
  const out = await putBack(fakeDb({ publishError: "Needs approval from 2 team member(s) (has 1)" }), row, {}, "");
  assert.equal(out.published, false);
  assert.match(out.message, /waiting under Drafts/);
});
