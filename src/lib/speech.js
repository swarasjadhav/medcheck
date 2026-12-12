// Reading text aloud with the browser's or phone's own voice. No data leaves the device.
//
// Chrome needs care, or it plays nothing at all:
//   - Its list of voices loads after the page, so we wait for it (up to about a second).
//   - Its online "Google" voices can fail without a sound, so we prefer a voice on the device.
//   - Long text can stop or never start, so we read short pieces one after another.
//   - Speech can get stuck after an earlier read, so we cancel and resume before speaking.

/** Splits text into pieces of at most max characters, at sentence ends where it can. Pure. */
export function speechChunks(text, max = 180) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?;:]+[.!?;:]*\s*/g) ?? [clean];
  const out = [];
  let cur = "";
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (const s of sentences) {
    if ((cur + s).length <= max) { cur += s; continue; }
    push();
    if (s.length <= max) { cur = s; continue; }
    // One very long sentence: break it at spaces.
    for (const word of s.split(" ")) {
      if ((cur + " " + word).trim().length > max) push();
      cur = cur ? `${cur} ${word}` : word;
    }
  }
  push();
  return out;
}

/** The best voice for a language: on the device first, then the default, then any. Pure. */
export function pickVoice(voices, lang = "en-US") {
  const base = lang.slice(0, 2).toLowerCase();
  const fits = (voices ?? []).filter((v) => String(v.lang || "").toLowerCase().replace("_", "-").startsWith(base));
  return (
    fits.find((v) => v.localService && v.lang === lang && v.default) ||
    fits.find((v) => v.localService && v.lang === lang) ||
    fits.find((v) => v.localService) ||
    fits.find((v) => v.default) ||
    fits[0] ||
    null
  );
}

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

function loadVoices(synth) {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { synth.removeEventListener?.("voiceschanged", done); resolve(synth.getVoices()); };
    synth.addEventListener?.("voiceschanged", done);
    setTimeout(done, 1200);
  });
}

// Chrome drops an utterance's events if nothing holds on to it, so the current ones live here.
let current = [];

export function stopSpeaking() {
  current = [];
  if (canSpeak()) window.speechSynthesis.cancel();
}

/**
 * Reads text aloud. Calls onEnd when it finishes or is stopped, and onError(message) if the
 * browser couldn't play it.
 */
export async function speak(text, { lang = "en-US", onEnd, onError } = {}) {
  if (!canSpeak()) { onError?.("This browser can't read pages aloud."); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const voice = pickVoice(await loadVoices(synth), lang);
  const pieces = speechChunks(text);
  const mine = pieces.map((piece) => {
    const u = new window.SpeechSynthesisUtterance(piece);
    u.lang = voice?.lang || lang;
    if (voice) u.voice = voice;
    u.rate = 1;
    return u;
  });
  current = mine;
  let started = false;
  mine.forEach((u, i) => {
    u.onstart = () => { started = true; };
    u.onend = () => { if (i === mine.length - 1 && current === mine) { current = []; onEnd?.(); } };
    u.onerror = (e) => {
      if (current !== mine) return; // stopped on purpose
      if (e.error === "interrupted" || e.error === "canceled") return;
      current = [];
      synth.cancel();
      onError?.("Your browser couldn't play the voice. Check that your sound is on, then try again.");
    };
  });
  mine.forEach((u) => synth.speak(u));
  synth.resume(); // Chrome can be left paused by an earlier read
  // If nothing started after a few seconds, say so instead of staying silent.
  setTimeout(() => {
    if (current === mine && !started && !synth.speaking) {
      current = [];
      synth.cancel();
      onError?.("Your browser didn't play any sound. Check that your sound is on, then try again.");
    }
  }, 4000);
}
