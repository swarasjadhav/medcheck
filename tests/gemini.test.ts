import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { makeAsk, Refused } from "../api/_lib/agent.js";
import { checkerModel, draftModel, geminiCostUsd, toGeminiSchema, type GenFn, type GenResult } from "../api/_lib/gemini.js";

const reply = (over: Partial<GenResult>): GenFn => async () => ({
  text: "{}", finishReason: "STOP", blockReason: null, web: [], usage: { input_tokens: 10, output_tokens: 5 }, ...over,
});
const Schema = z.object({ category: z.enum(["a", "b"]), note: z.string().nullable() });

test("Gemini answers are read as JSON and must match the shape", async () => {
  const ok = await makeAsk(reply({ text: '{"category":"a","note":null}' }))("sort", Schema, "sys", "p", 100);
  assert.deepEqual(ok.data, { category: "a", note: null });
  assert.deepEqual(ok.usage, { input_tokens: 10, output_tokens: 5 });
  await assert.rejects(makeAsk(reply({ text: "not json" }))("sort", Schema, "sys", "p", 100), /valid JSON/);
  await assert.rejects(makeAsk(reply({ text: '{"category":"zzz","note":null}' }))("sort", Schema, "sys", "p", 100), /expected shape/);
  await assert.rejects(makeAsk(reply({ finishReason: "MAX_TOKENS", text: '{"categ' }))("sort", Schema, "sys", "p", 100), /MAX_TOKENS/);
});

test("a safety stop from Google counts as a refusal, so the claim goes to the team", async () => {
  await assert.rejects(makeAsk(reply({ finishReason: "SAFETY", text: "" }))("sort", Schema, "sys", "p", 100), Refused);
  await assert.rejects(makeAsk(reply({ blockReason: "PROHIBITED_CONTENT", finishReason: null }))("sort", Schema, "sys", "p", 100), Refused);
});

test("the schema sent to Gemini lists null in the type, with no $schema key", () => {
  const j = toGeminiSchema(Schema) as { $schema?: string; properties: { note: { type: unknown }; category: { enum: string[] } } };
  assert.equal(j.$schema, undefined);
  assert.deepEqual(j.properties.note.type, ["string", "null"]);
  assert.deepEqual(j.properties.category.enum, ["a", "b"]);
});

test("the drafter and checker are different, cheap models; unknown names fall back to them", () => {
  const before = { ...process.env };
  delete process.env.GEMINI_MODEL; delete process.env.GEMINI_CHECKER_MODEL;
  assert.equal(draftModel(), "gemini-2.5-flash-lite");
  assert.equal(checkerModel(), "gemini-3.5-flash-lite");
  process.env.GEMINI_MODEL = "gemini-made-up";
  assert.equal(draftModel(), "gemini-2.5-flash-lite");
  process.env.GEMINI_MODEL = "gemini-3.1-flash-lite";
  assert.equal(draftModel(), "gemini-3.1-flash-lite");
  Object.assign(process.env, before);
  if (!before.GEMINI_MODEL) delete process.env.GEMINI_MODEL;
});

test("costs use Google's paid-tier prices, so the spending caps still work on the paid tier", () => {
  assert.equal(geminiCostUsd("gemini-2.5-flash-lite", { input: 1_000_000, output: 1_000_000 }), 0.5);
  assert.equal(geminiCostUsd("gemini-3.5-flash-lite", { input: 10_000, output: 2_000 }), 0.008);
});
