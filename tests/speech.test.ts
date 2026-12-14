import assert from "node:assert/strict";
import { test } from "node:test";
import { pickVoice, rankVoices, speechChunks } from "../src/lib/speech.js";

test("long text is read in short pieces, split at sentence ends", () => {
  const text = "Exercise helps. ".repeat(30) + "x".repeat(10) + " " + "word ".repeat(60);
  const pieces = speechChunks(text, 180);
  assert.ok(pieces.length > 3);
  assert.ok(pieces.every((p) => p.length <= 180 && p.length > 0));
  assert.equal(pieces.join(" ").replace(/\s+/g, " "), text.replace(/\s+/g, " ").trim());
  assert.deepEqual(speechChunks("  "), []);
});

const MAC_CHROME = [
  { name: "Albert", lang: "en-US", localService: true, default: false },
  { name: "Fred", lang: "en-US", localService: true, default: true },
  { name: "Samantha", lang: "en-US", localService: true, default: false },
  { name: "Ava (Premium)", lang: "en-US", localService: true, default: false },
  { name: "Google US English", lang: "en-US", localService: false, default: false },
  { name: "Daniel", lang: "en-GB", localService: true, default: false },
  { name: "Mónica", lang: "es-ES", localService: true, default: false },
];

test("the nicest voice is picked, and novelty or robotic voices never are", () => {
  assert.equal(pickVoice(MAC_CHROME, "en-US")?.name, "Ava (Premium)");
  assert.equal(pickVoice(MAC_CHROME.filter((v) => !v.name.startsWith("Ava")), "en-US")?.name, "Samantha");
  const ranked = rankVoices(MAC_CHROME, "en-US").map((v: { name: string }) => v.name);
  assert.ok(!ranked.includes("Albert") && !ranked.includes("Fred"));
  assert.ok(ranked.includes("Google US English") && ranked.includes("Daniel"));
  assert.equal(pickVoice([MAC_CHROME[0], MAC_CHROME[1]], "en-US"), null);
  assert.equal(pickVoice(MAC_CHROME, "es")?.name, "Mónica");
  assert.equal(pickVoice([], "en-US"), null);
});

test("the person's chosen voice is used when this device has it", () => {
  assert.equal(pickVoice(MAC_CHROME, "en-US", "Daniel")?.name, "Daniel");
  assert.equal(pickVoice(MAC_CHROME, "en-US", "A voice from another phone")?.name, "Ava (Premium)");
});
