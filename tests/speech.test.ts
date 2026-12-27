import assert from "node:assert/strict";
import { test } from "node:test";
import { pickVoice, rankVoices, speak, speechChunks, stopSpeaking } from "../src/lib/speech.js";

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

// A pretend phone. Like an iPhone, it ignores speech, with no error, unless the first one comes
// during a tap. Voices named in `silent` never play.
function fakePhone(voices: { name: string; lang: string; localService: boolean }[], silent: string[] = []) {
  const said: { text: string; voice: string | null }[] = [];
  const phone = { tapping: false, unlocked: false, cancels: 0, said };
  const synth = {
    speaking: false, pending: false,
    getVoices: () => voices,
    cancel() { phone.cancels++; },
    resume() {},
    speak(u: any) {
      if (phone.tapping) phone.unlocked = true;
      if (!phone.unlocked) return;
      if (silent.includes(u.voice?.name ?? "default")) return;
      said.push({ text: u.text, voice: u.voice?.name ?? null });
      queueMicrotask(() => { u.onstart?.(); u.onend?.(); });
    },
  };
  class Utterance { text: string; voice = null; constructor(text: string) { this.text = text; } }
  (globalThis as any).window = { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance };
  const tap = (fn: () => void) => { phone.tapping = true; fn(); phone.tapping = false; };
  return { phone, tap };
}

test("Listen starts during the tap, even when no voices have loaded, or iPhones stay silent", async (t) => {
  t.after(() => { stopSpeaking(); delete (globalThis as any).window; });
  const { phone, tap } = fakePhone([]);
  const ended = new Promise<void>((resolve, reject) => {
    tap(() => speak("Hello there.", { voiceName: "", onEnd: resolve, onError: (m: string) => reject(new Error(m)) }));
  });
  assert.deepEqual(phone.said, [{ text: "Hello there.", voice: null }]);
  assert.equal(phone.cancels, 0, "nothing was playing, so nothing is canceled");
  await ended;
});

test("a voice that plays nothing is swapped for a device voice, then the default, then a message", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => { stopSpeaking(); delete (globalThis as any).window; });
  const voices = [
    { name: "Google US English", lang: "en-US", localService: false },
    { name: "Plain voice", lang: "en-US", localService: true },
  ];
  const errors: string[] = [];
  const run = async (silent: string[]) => {
    const { phone, tap } = fakePhone(voices, silent);
    tap(() => speak("Hello.", { voiceName: "", onError: (m: string) => errors.push(m) }));
    for (let i = 0; i < 3; i++) {
      await Promise.resolve(); // lets a voice that plays say it started
      t.mock.timers.tick(1500);
    }
    stopSpeaking();
    return phone.said.map((s) => s.voice);
  };
  assert.deepEqual(await run(["Google US English"]), ["Plain voice"]);
  assert.deepEqual(await run(["Google US English", "Plain voice"]), [null]);
  assert.deepEqual(errors, []);
  assert.deepEqual(await run(["Google US English", "Plain voice", "default"]), []);
  assert.equal(errors.length, 1);
});
