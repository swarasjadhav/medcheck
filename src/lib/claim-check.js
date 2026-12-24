// Is this a health claim we can check? Plain code, no AI, used by the chat (before anything is
// sent) and by the server's safety gate (api/_lib/safety.ts). When it isn't, the person gets a
// friendly nudge with an example of how to ask, built from their own words. The AI also flags
// claims that are too vague or not about health once it reads the sources (api/_lib/digest.ts).
import { ASSISTANT_NAME } from "./assistant.js";

const EXAMPLE = '"Does sugar make kids hyperactive?"';

const wordsOf = (text) => String(text || "").split(/\s+/).filter((w) => /\p{L}/u.test(w));
const clean = (w) => w.toLowerCase().replace(/[^a-z'-]/g, "");

/** A word that reads like a word: has a vowel, no long run of consonants, no letter typed 4 times. */
function readable(w) {
  const x = clean(w);
  if (!x) return true; // other alphabets: leave it to the search
  if (/(.)\1{3,}/.test(x)) return false;
  if (/(asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|zxcv|xcvb|cvbn|vbnm)/.test(x)) return false;
  if (x.length <= 4) return /[aeiouy]/.test(x) || /^[a-z]{2,4}$/.test(x); // short words and initials (MSG, UV)
  return /[aeiouy]/.test(x) && !/[^aeiouy'-]{6,}/.test(x);
}

const plural = (w) => /[^su]s$/.test(w) && !/(ss|us|is)$/.test(w);
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
function examplesFor(topic) {
  const t = topic.toLowerCase();
  const be = plural(t.split(" ").pop() || "") ? "Are" : "Is";
  const does = plural(t.split(" ").pop() || "") ? "Do" : "Does";
  return `"${be} ${t} bad for you?" or "${does} ${t} help you sleep better?"`;
}

const ONLY_TOPIC = /^(?:what(?:'s| is| are)|tell me (?:about|abt)|info (?:on|about)|information (?:on|about)|define|explain|facts? (?:on|about)|talk about)\s+(?:an?\s+|the\s+)?([a-z][a-z' -]{1,40}?)\??$/i;

/**
 * null when the text looks like a claim we can check. Otherwise { kind: "not_a_claim", message }
 * with a friendly nudge. Pure.
 */
export function claimProblem(raw) {
  const text = String(raw || "").trim().replace(/\s+/g, " ");
  const words = wordsOf(text);
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (!words.length) {
    return { kind: "not_a_claim", message: `Type a health claim you've heard, like ${EXAMPLE}, and I'll look into it with you.` };
  }
  const unreadable = words.filter((w) => !readable(w)).length;
  if (unreadable > 0 && unreadable >= Math.ceil(words.length / 2)) {
    return { kind: "not_a_claim", message: `Hmm, I couldn't quite read that one. Could you type it again as a health claim, like ${EXAMPLE}?` };
  }
  if (words.length < 2 || letters < 6) {
    const w = clean(words[0]);
    if (words.length === 1 && w.length >= 3) {
      return { kind: "not_a_claim", message: `What have you heard about ${w}? Ask me in a full sentence, like ${examplesFor(w)}, and I'll find the research.` };
    }
    return { kind: "not_a_claim", message: `Type the whole health claim you've heard, like ${EXAMPLE}, and I'll check it.` };
  }
  const topic = ONLY_TOPIC.exec(text);
  if (topic && topic[1].trim().split(" ").length <= 3) {
    const t = topic[1].trim();
    return {
      kind: "not_a_claim",
      message: `I'm ${ASSISTANT_NAME}, and I'm best at checking claims, things people say are true about health. About ${t}, you could ask ${examplesFor(t)}`,
    };
  }
  return null;
}

/** True when claimProblem finds nothing wrong. */
export const looksLikeClaim = (text) => claimProblem(text) === null;
