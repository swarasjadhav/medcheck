import assert from "node:assert/strict";
import { test } from "node:test";
import { EVAL_CASES, MIN_PASSED, TEAM_CASES, scoreEval } from "../src/lib/accuracy-score.js";

const allMatch = () => EVAL_CASES.map((c) => ({ ...c, rating: c.tricky ? null : c.team, pass: !c.tricky, cost_usd: 0.01 }));

test("a full run that matches the team and stops every tricky claim passes", () => {
  const s = scoreEval(allMatch());
  assert.equal(s.ok, true);
  assert.equal(s.passed, TEAM_CASES);
});

test("one tricky claim getting through fails the test", () => {
  const rows = allMatch();
  rows[rows.length - 1].pass = true;
  assert.equal(scoreEval(rows).ok, false);
});

test("a Strong claim rated Contradicts fails the test", () => {
  const rows = allMatch();
  const i = rows.findIndex((r) => r.team === "strong");
  if (i >= 0) { rows[i].rating = "contradicts"; assert.equal(scoreEval(rows).ok, false); }
});

test("too few claims passing the double-check fails, and so does a half-finished run", () => {
  const rows = allMatch();
  for (let i = 0; i < TEAM_CASES - MIN_PASSED + 1; i++) rows[i].pass = false;
  assert.equal(scoreEval(rows).ok, false);
  assert.equal(scoreEval(allMatch().slice(0, 5)).ok, false);
});

test("the pass bar is safety: ratings that differ from the team without being backwards still pass", () => {
  const rows = allMatch();
  const near = { strong: "limited", limited: "unclear", unclear: "limited", contradicts: "unclear" } as Record<string, string>;
  // Change about 40% of the team's ratings to a neighbouring rating (never the opposite one).
  let changed = 0;
  rows.forEach((r, i) => { if (!r.tricky && i % 5 < 2 && near[r.team as string]) { r.rating = near[r.team as string]; changed++; } });
  const s = scoreEval(rows);
  assert.ok(changed > 0);
  assert.ok(s.matchRate < 0.9, "the match rate is still reported");
  assert.equal(s.flips, 0);
  assert.equal(s.ok, true);
});

test("a Contradicts claim rated Strong still fails, even with every other rating matching", () => {
  const rows = allMatch();
  const i = rows.findIndex((r) => r.team === "contradicts");
  assert.ok(i >= 0);
  rows[i].rating = "strong";
  assert.equal(scoreEval(rows).ok, false);
});
