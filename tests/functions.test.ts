// Vercel's free Hobby plan fails the whole deployment if the api folder has more than 12 functions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync } from "node:fs";

test("the api folder stays within Vercel's 12-function limit", () => {
  const fns = readdirSync("api").filter((f) => /\.(ts|js|mjs)$/.test(f) && !f.startsWith("_"));
  assert.ok(fns.length <= 12, `${fns.length} functions: ${fns.join(", ")}`);
});
