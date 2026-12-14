import assert from "node:assert/strict";
import { test } from "node:test";
import { sortForPublishAll } from "../src/lib/publish-all.js";

const draft = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  origin: "team",
  content: { claim: `Claim ${id}`, verdict: "limited", short: "Some small studies point this way, but the evidence is thin." },
  draft_reviews: [{ reviewer_id: "u1", decision: "approve" }],
  ai_checks: [],
  ...over,
});

test("Publish all takes only approved drafts with no warning and nobody asking for changes", () => {
  const { ready, skipped } = sortForPublishAll([
    draft("a"),
    draft("b", { draft_reviews: [] }),
    draft("c", { draft_reviews: [{ reviewer_id: "u1", decision: "request_changes", note: "fix it" }] }),
    draft("d", { draft_reviews: [{ reviewer_id: "u1", decision: "approve" }, { reviewer_id: "u2", decision: "request_changes" }] }),
    draft("e", { ai_checks: [{ passed: false, reasons: ["overstates"] }] }),
    draft("f", { ai_checks: [{ passed: true, reasons: [] }] }),
  ]);
  assert.deepEqual(ready.map((d) => d.id), ["a", "f"]);
  assert.deepEqual(skipped.map((s) => [s.draft.id, s.why]), [
    ["b", "no approvals yet"],
    ["c", "sent back for changes"],
    ["d", "sent back for changes"],
    ["e", "warning: the AI double-check didn't pass"],
  ]);
});

test("an approved draft with a warning is still skipped, even with a written reason", () => {
  const { ready, skipped } = sortForPublishAll([
    draft("g", { ai_checks: [{ passed: false }], draft_reviews: [{ reviewer_id: "u1", decision: "approve", note: "I checked the studies myself and it is right." }] }),
  ]);
  assert.equal(ready.length, 0);
  assert.match(skipped[0].why, /warning/);
  assert.deepEqual(sortForPublishAll([]), { ready: [], skipped: [] });
});
