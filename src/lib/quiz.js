// Picks the true-or-false questions for the quiz. Plain code, no AI and no network: it uses the
// claims already loaded on the device.
//
// - Only claims the team has reviewed are used.
// - Only claims with a fair true or false answer are used. "Unclear" has neither, so it's never asked.
// - Every question is new until you've seen them all (kept on this device only).
// - Claims worded almost the same count as the same question.
// - Each round has 2 to 4 true claims, so you can't guess by always picking one side.
import { provenance } from "./provenance.js";
import { SAYS_LINK, SAYS_NOT_SUPPORTED, SAYS_UNCLEAR, summaryContradictsRating } from "./rating-check.js";

export const QUESTIONS_PER_ROUND = 6;
const KEY = "medcheck.quizSeen.v1";

// Published claims that would make an unfair question: the rating doesn't fit the claim's own summary,
// or the studies point both ways. Each is left out only while it has this rating: once the team
// changes the rating, the claim can come back to the quiz by itself.
export const HELD_BACK = {
  "drinking-sugary-drinks-raises-the-risk-of-type-2-diabetes": "contradicts",
  "masks-reduce-the-spread-of-respiratory-infections": "contradicts",
  "drinking-coffee-lowers-the-risk-of-type-2-diabetes": "contradicts",
  "handwriting-notes-helps-you-remember-more-than-typing": "contradicts",
  "sleeping-in-on-the-weekends-is-a-good-habit": "contradicts",
  "multivitamins-disease": "limited",
  "probiotics-gut-health": "limited",
  "depression-is-very-difficult-to-treat": "limited",
  "catching-up-on-sleep-over-the-weekend-makes-up-for-lost-sleep": "limited",
  "skipping-meals-helps-you-lose-weight": "limited",
};

/** The quiz's answer: strong or some support counts as true, evidence against counts as false. */
export function quizAnswer(topic) {
  if (topic.verdict === "strong" || topic.verdict === "limited") return true;
  return topic.verdict === "contradicts" ? false : null;
}

/** "Limited" only counts as true when the summary really leans that way. */
function leansTrue({ claim, short }) {
  if (SAYS_UNCLEAR.test(short) || SAYS_NOT_SUPPORTED.test(short)) return false;
  if (/\bnot necessarily\b|\bevidence\b[^.]*\blimited\b/i.test(short)) return false;
  // "X causes Y" isn't true just because studies found a link.
  return !(/\b(causes?|makes?)\b/i.test(claim) && (SAYS_LINK.test(short) || /\blinks?\b/i.test(short)));
}

export function isFairQuestion(topic) {
  const short = topic.short || "";
  return (
    provenance(topic).kind === "team" && // nobody is told they're wrong by a claim still under review
    quizAnswer(topic) !== null &&
    !/^\s*(is|are|do|does|can|will|should)\b|\?\s*$/i.test(topic.claim) && // a question, not a statement
    (topic.sources || []).length > 0 &&
    HELD_BACK[topic.id] !== topic.verdict &&
    !summaryContradictsRating(short, topic.verdict, { claim: topic.claim }) &&
    (topic.verdict !== "limited" || leansTrue(topic))
  );
}

const FILLER = new Set(
  ("a an the and or of to in on at for from by with is are be do does not you your it if can will should must need " +
    "more than every single day daily makes make causes cause leads lead helps help body everyone").split(" "),
);
const keyWords = (claim) =>
  new Set(
    (claim.toLowerCase().replace(/\b8\b/g, "eight").match(/[a-z]+/g) || [])
      .map((w) => (w.length > 4 ? w.replace(/(ing|es|s)$/, "") : w))
      .filter((w) => w.length > 1 && !FILLER.has(w)),
  );

/** Two claims that ask nearly the same thing, such as "sugar causes hyperactivity" in two wordings. */
export function looksAlike(a, b) {
  const x = keyWords(a.claim);
  const y = keyWords(b.claim);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= 2 && shared / Math.min(x.size, y.size) >= 0.75;
}

export function shuffle(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Adds random claims to the round, aiming for `trueCount` true ones, and never two that look alike. */
function fill(candidates, picked, trueCount, random) {
  const round = [...picked];
  const waiting = shuffle(candidates, random);
  const add = (wanted) => {
    for (const t of waiting) {
      if (round.length >= QUESTIONS_PER_ROUND) return;
      if (wanted(t) && !round.some((p) => p.id === t.id || looksAlike(p, t))) round.push(t);
    }
  };
  const count = (answer) => round.filter((t) => quizAnswer(t) === answer).length;
  add((t) => quizAnswer(t) && count(true) < trueCount);
  add((t) => !quizAnswer(t) && count(false) < QUESTIONS_PER_ROUND - trueCount);
  add(() => true); // one side ran short
  return round;
}

/**
 * A new round of questions. `seen` lists the ids already asked, oldest first. `avoid` is a claim
 * shown elsewhere on the screen (today's myth).
 * Returns { round, seen }: `seen` comes back shorter when the questions have started over.
 * @param {any[]} topics @param {string[]} [seen]
 * @param {{ avoid?: any, random?: () => number }} [options]
 */
export function pickRound(topics, seen = [], { avoid = null, random = Math.random } = {}) {
  const fair = topics.filter((t) => isFairQuestion(t) && !(avoid && (t.id === avoid.id || looksAlike(t, avoid))));
  const asked = fair.filter((t) => seen.includes(t.id));
  const fresh = fair.filter((t) => !seen.includes(t.id) && !asked.some((a) => looksAlike(a, t)));
  const trueCount = 2 + Math.floor(random() * 3);

  const round = fill(fresh, [], trueCount, random);
  const mixed = new Set(round.map(quizAnswer)).size === 2;
  if (round.length === QUESTIONS_PER_ROUND && mixed) return { round: shuffle(round, random), seen };

  // Nearly everything has been asked, so start over: the last few new ones first, then older ones,
  // and the round just played only if there's nothing else.
  const recent = seen.slice(-QUESTIONS_PER_ROUND);
  const start = mixed ? round : round.slice(0, 2);
  const again = fill(fair.filter((t) => !recent.includes(t.id)), start, trueCount, random);
  return { round: shuffle(fill(fair, again, trueCount, random), random), seen: recent };
}

export function readSeen(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function saveSeen(seen, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(seen));
  } catch {
    // storage full or blocked: questions are still random, they just may repeat
  }
}

/** Moves a claim to the end of the list, which is the most recently asked. */
export function markSeen(id, storage = globalThis.localStorage) {
  saveSeen([...readSeen(storage).filter((s) => s !== id), id], storage);
}
