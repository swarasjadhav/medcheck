import assert from "node:assert/strict";
import { test } from "node:test";
import { findPopularClaims, pagesForToday, parsePageList } from "../api/_lib/popular.js";
import { pickTopics } from "../api/_lib/autodraft.js";
import type { GenFn } from "../api/_lib/gemini.js";

const page = `<html><body><main><h1>Diet myths</h1><p>${"Some people believe that eating late at night makes you gain weight. ".repeat(6)}</p></main></body></html>`;
const fetchOk = (async (url: string) => {
  if (url !== "https://medlineplus.gov/ency/patientinstructions/000895.htm") throw new Error("not allowed");
  return new Response(page, { headers: { "content-type": "text/html" } });
}) as never;

test("the page list keeps only https pages on the allow-list, and rotates by day", () => {
  const list = parsePageList("# note\nhttps://medlineplus.gov/a\nhttp://medlineplus.gov/b\nhttps://blog.example.com/c\nhttps://www.nhs.uk/d\n");
  assert.deepEqual(list, ["https://medlineplus.gov/a", "https://www.nhs.uk/d"]);
  assert.deepEqual(pagesForToday(list, 1, 0), ["https://medlineplus.gov/a"]);
  assert.deepEqual(pagesForToday(list, 1, 1), ["https://www.nhs.uk/d"]);
});

test("popular claims come from the page, cleaned and gated", async () => {
  const gen: GenFn = async () => ({
    text: JSON.stringify({ claims: ["Eating late at night makes you gain weight", "Call 911 if you have chest pain", "x"] }),
    finishReason: "STOP", blockReason: null, web: [], usage: { input_tokens: 1000, output_tokens: 50 },
  });
  const r = await findPopularClaims(gen, ["https://medlineplus.gov/ency/patientinstructions/000895.htm", "https://evil.example/x"], fetchOk);
  assert.deepEqual(r.claims, ["Eating late at night makes you gain weight"]);
  assert.ok(r.cost_usd > 0 && r.cost_usd < 0.001);
});

test("people's questions come first, then popular claims, then ideas", () => {
  const known = { texts: new Set<string>(), slugs: new Set<string>() };
  assert.deepEqual(pickTopics(["Does coffee stunt growth"], ["Idea claim one here"], known, 3, ["Popular claim from a page"]),
    ["Does coffee stunt growth", "Popular claim from a page", "Idea claim one here"]);
});
