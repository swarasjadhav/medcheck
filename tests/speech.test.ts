import assert from "node:assert/strict";
import { test } from "node:test";
import { pickVoice, speechChunks } from "../src/lib/speech.js";

test("long text is read in short pieces, split at sentence ends", () => {
  const text = "Exercise helps. ".repeat(30) + "x".repeat(10) + " " + "word ".repeat(60);
  const pieces = speechChunks(text, 180);
  assert.ok(pieces.length > 3);
  assert.ok(pieces.every((p) => p.length <= 180 && p.length > 0));
  assert.equal(pieces.join(" ").replace(/\s+/g, " "), text.replace(/\s+/g, " ").trim());
  assert.deepEqual(speechChunks("  "), []);
});

test("a voice on the device is picked before an online one", () => {
  const voices = [
    { name: "Google US English", lang: "en-US", localService: false, default: true },
    { name: "Samantha", lang: "en-US", localService: true, default: false },
    { name: "Monica", lang: "es-ES", localService: true, default: false },
  ];
  assert.equal(pickVoice(voices, "en-US")?.name, "Samantha");
  assert.equal(pickVoice(voices, "es")?.name, "Monica");
  assert.equal(pickVoice([], "en-US"), null);
});
