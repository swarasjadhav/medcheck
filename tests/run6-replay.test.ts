// What the first four claims of the Dec 28 accuracy run showed, replayed with no AI and no cost.
// The vitamin C notes are copied from its "How it was rated" lines (tests/fixtures/run6-notes.json).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EXACT_WORDS, makeAsk, NOTE_RULES } from "../api/_lib/agent.js";
import { rate, type StudyNote } from "../api/_lib/rubric.js";
import { z } from "zod";

const saved: { case: number; notes: StudyNote[] }[] = JSON.parse(readFileSync(new URL("./fixtures/run6-notes.json", import.meta.url), "utf8"));
const vitaminC = saved.find((s) => s.case === 3)!.notes;

test("vitamin C came out Unclear because four reviews were noted as mixed", () => {
  const asRun = rate(vitaminC);
  assert.equal(asRun.rating, "unclear");
  assert.ok(asRun.trace.includes("Support 22, against 42, total 75; good studies: 1 for, 6 against"));
  // The same studies, if those reviews are noted as finding that no fewer people caught colds.
  const reviews = vitaminC.map((s) => (s.design === "systematic_review_meta_analysis" && s.direction === "mixed" ? { ...s, direction: "no_effect" as const } : s));
  assert.equal(rate(reviews).rating, "contradicts");
});

test("a shorter illness isn't prevention, but fewer cases in one group still counts as mixed", () => {
  assert.match(NOTE_RULES, /sick for less time or less badly, that alone is no_effect/);
  assert.match(NOTE_RULES, /fewer people got it in some group \(for example only athletes\), it is still mixed/);
});

test("the summary and its rewrite get the exact-words rules and thinking time", async () => {
  assert.match(EXACT_WORDS, /an update of a review is the same review/);
  const levels: Record<string, string | undefined> = {};
  for (const step of ["summary", "fix", "sort"] as const) {
    const ask = makeAsk(async (req) => { levels[step] = req.thinking; return { text: "{}", usage: { input_tokens: 1, output_tokens: 1 } } as never; });
    await ask(step, z.object({}), "", "", 100);
  }
  assert.deepEqual(levels, { summary: "low", fix: "low", sort: "off" });
});
