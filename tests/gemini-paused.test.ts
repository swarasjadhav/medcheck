// Google's terms don't allow Gemini in an app teens are likely to use, so no call is made unless
// GEMINI_ENABLED=true is set on purpose, even with a key and the other AI switches on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { geminiReady, makeGen } from "../api/_lib/gemini.js";

test("Gemini stays off with a key unless GEMINI_ENABLED is true", () => {
  const before = { ...process.env };
  try {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.AI_ANSWERS_ENABLED = "true";
    process.env.AI_CRON_ENABLED = "true";
    delete process.env.GEMINI_ENABLED;
    assert.equal(geminiReady(), false);
    assert.throws(() => makeGen(), /paused/);
    process.env.GEMINI_ENABLED = "true";
    assert.equal(geminiReady(), true);
    assert.doesNotThrow(() => makeGen());
    delete process.env.GEMINI_API_KEY;
    assert.equal(geminiReady(), false);
  } finally {
    process.env = before;
  }
});

test("every server function that can call Gemini checks geminiReady first", () => {
  for (const f of readdirSync("api").filter((x) => x.endsWith(".ts"))) {
    const src = readFileSync(`api/${f}`, "utf8");
    if (src.includes("makeGen(")) assert.match(src, f.startsWith("team-") ? /!teamAiReady\(\)/ : /!geminiReady\(\)|!\(summary \? claudePublicReady\(\) : geminiReady\(\)\)/, f);
    assert.doesNotMatch(src, /process\.env\.GEMINI_API_KEY/, f);
  }
});
