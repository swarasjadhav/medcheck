// Reading text aloud with the browser's or phone's own voice. No data leaves the device.
//
// iPhones only allow speech that starts during the tap itself. If we wait for anything first, even
// the list of voices, the iPhone ignores us without an error. So speak() never waits: it uses the
// voices that are ready, or the phone's own default voice when none are.
//
// Chrome needs care, or it plays nothing at all:
//   - Its list of voices loads after the page, so warmUpVoices() asks for it early.
//   - Its online "Google" voices sound nice but can fail without a sound, so if one plays nothing
//     we try again with a voice on the device, then with the default voice.
//   - Long text can stop or never start, so we read short pieces one after another.
//   - Speech can get stuck after an earlier read, so we cancel and resume before speaking.
//     We only cancel when something is playing, because some phones drop speech that comes right
//     after a cancel.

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

// Voices that sound most natural, best first. All free and part of the device or browser.
// Apple's "Premium" and "Enhanced" voices, and voices named Natural or Neural, are the newer ones.
const NICE_NAMES = [/\(premium\)/i, /\(enhanced\)/i, /natural/i, /neural/i,
  /^ava\b/i, /^samantha\b/i, /^zoe\b/i, /^allison\b/i, /^evan\b/i, /^nathan\b/i, /^susan\b/i, /^karen\b/i,
  /^serena\b/i, /^daniel\b/i, /^moira\b/i, /^google us english/i, /^google uk english female/i,
  /^microsoft (aria|jenny|guy|michelle)/i, /^paulina\b/i, /^m[oó]nica\b/i, /^google espa[nñ]ol/i];
// Novelty and older robotic voices that ship with Macs: never picked by themselves.
const ODD_NAMES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley|deranged|hysterical|pipe organ)\b/i;

const langOf = (v) => String(v?.lang || "").toLowerCase().replace("_", "-");

/** How good a voice should sound, higher is better. Pure. */
export function voiceScore(v, lang = "en-US") {
  const want = lang.toLowerCase();
  if (!langOf(v).startsWith(want.slice(0, 2))) return -1;
  if (ODD_NAMES.test(v.name || "")) return 0;
  const rank = NICE_NAMES.findIndex((re) => re.test(v.name || ""));
  let score = 10 + (rank >= 0 ? (NICE_NAMES.length - rank) * 10 : 0);
  if (langOf(v) === want) score += 5;
  if (v.localService) score += 3; // works offline
  if (v.default) score += 1;
  return score;
}

/** The voices worth offering for a language, best first. Pure. */
export function rankVoices(voices, lang = "en-US") {
  return (voices ?? []).map((v) => ({ v, s: voiceScore(v, lang) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || String(a.v.name).localeCompare(String(b.v.name))).map((x) => x.v);
}

/** The voice to use: the person's choice if this device has it, otherwise the nicest one. Pure. */
export function pickVoice(voices, lang = "en-US", chosen = "") {
  const mine = chosen && (voices ?? []).find((v) => v.name === chosen && langOf(v).startsWith(lang.slice(0, 2).toLowerCase()));
  return mine || rankVoices(voices, lang)[0] || null;
}

// The person's chosen voice, saved on this device. Empty means automatic.
const KEY = "medcheck.voice";
export function getVoiceChoice() {
  try { return localStorage.getItem(KEY) || ""; } catch { return ""; }
}
export function setVoiceChoice(name) {
  try { if (name) localStorage.setItem(KEY, name); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}

/** A little slower than normal, which is easier to follow. */
export const SPEECH_RATE = 0.92;

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

export function loadVoices(synth = window.speechSynthesis) {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { synth.removeEventListener?.("voiceschanged", done); resolve(synth.getVoices()); };
    synth.addEventListener?.("voiceschanged", done);
    setTimeout(done, 1200);
  });
}

/** Asks the browser to load its voices, so they're ready when the person taps Listen. */
export function warmUpVoices() {
  if (canSpeak()) window.speechSynthesis.getVoices();
}

function clearSpeech(synth) {
  if (synth.speaking || synth.pending) synth.cancel();
}

// Chrome drops an utterance's events if nothing holds on to it, so the current ones live here.
let current = [];

export function stopSpeaking() {
  current = [];
  if (canSpeak()) window.speechSynthesis.cancel();
}

const NO_SOUND = "We couldn't play any sound. Check that your volume is up and silent mode is off, then try again. "
  + "If you opened MedCheck inside another app, open it in Safari or Chrome instead.";

/**
 * Reads text aloud. Calls onEnd when it finishes, and onError(message) if the browser couldn't play
 * it. Call it straight from a tap, with nothing awaited before it, or iPhones stay silent.
 * @param {string} text
 * @param {{ lang?: string, voiceName?: string, onEnd?: () => void, onError?: (message: string) => void }} [options]
 */
export function speak(text, { lang = "en-US", voiceName = getVoiceChoice(), onEnd, onError } = {}) {
  if (!canSpeak()) { onError?.("This browser can't read pages aloud."); return; }
  const synth = window.speechSynthesis;
  const pieces = speechChunks(text);
  const tried = [];
  // The best voice first, then the best one on the device, then the browser's default (null).
  // Voices are looked up again each time, since they may have loaded since the last try.
  const nextVoice = () => {
    const voices = synth.getVoices();
    const local = rankVoices(voices, lang).find((v) => v.localService);
    return [pickVoice(voices, lang, voiceName), local, null]
      .find((v) => v !== undefined && !tried.includes(v?.name ?? null));
  };
  const attempt = () => {
    const voice = nextVoice();
    if (voice === undefined) { onError?.(NO_SOUND); return; }
    tried.push(voice?.name ?? null);
    play(synth, pieces, voice, lang, { onEnd, onFail: attempt });
  };
  attempt();
}

function play(synth, pieces, voice, lang, { onEnd, onFail }) {
  clearSpeech(synth);
  const mine = pieces.map((piece) => {
    const u = new window.SpeechSynthesisUtterance(piece);
    u.lang = voice?.lang || lang;
    if (voice) u.voice = voice;
    u.rate = SPEECH_RATE;
    return u;
  });
  current = mine;
  let started = false;
  const fail = () => {
    current = [];
    clearSpeech(synth);
    onFail();
  };
  mine.forEach((u, i) => {
    u.onstart = () => { started = true; };
    u.onend = () => { if (i === mine.length - 1 && current === mine) { current = []; onEnd?.(); } };
    u.onerror = (e) => {
      if (current !== mine) return; // stopped on purpose
      if (e.error === "interrupted" || e.error === "canceled") return;
      fail();
    };
  });
  mine.forEach((u) => synth.speak(u));
  synth.resume(); // Chrome can be left paused by an earlier read
  // The browser can ignore us without an error. If it holds nothing to say after a moment, or
  // hasn't started after a few seconds, try the next voice.
  setTimeout(() => {
    if (current === mine && !started && !synth.speaking && !synth.pending) fail();
  }, 1500);
  setTimeout(() => {
    if (current === mine && !started && !synth.speaking) fail();
  }, 4000);
}
