// Small talk for Ask MedCheck. Greetings, thanks, "what can you do" and "tell me a fact" are
// answered here in the app, with fixed friendly replies and no AI call, so they never use the
// daily AI limit and can never produce a rating or advice. A fact is always a claim the team
// already approved, shown with its real verdict. The guide has a name (assistant.js) and talks
// like a friendly, curious friend.
// Anything that isn't plainly small talk returns null and goes through the normal claim check.

import { ASSISTANT_NAME as NAME_ } from "./assistant.js";
import { EMERGENCY_MESSAGE, isEmergency } from "./emergency.js";

// Kept narrow on purpose: these get the emergency numbers before anything else.
const CRISIS = /\b(suicid\w*|kill (my|him|her|them)sel(f|ves)|end my life|want to die|self[- ]?harm|hurt(ing)? myself|cutting myself|can['’]?t breathe)/i;
export const CRISIS_MESSAGE =
  "I'm really glad you said something. If you're in danger or this is an emergency, call 911. " +
  "For thoughts of suicide or self-harm, you can call or text 988 any time to talk with someone. " +
  "MedCheck only checks health claims, so it can't help with emergencies.";

const ONE_GREETING = "(?:hi+|hello+|hey+|heya|hiya|howdy|yo|sup|wh?at'?s up|wassup|hola|greetings|good (?:morning|afternoon|evening|day))";
// One or more greetings in a row: "hey", "hey hi", "hello what's up".
const GREETING = `(${ONE_GREETING}(?: ${ONE_GREETING})*)`;
const NAME = `(?: (?:there|medcheck|bot|friend|buddy|everyone|guys|${NAME_.toLowerCase()}))*`;
const HOW = "(how are (you|u)( doing| today)?|how r u|how('?s| is) it going|how (are )?you doing|how('?s| is) (your|ur) day( going)?|you good|how have you been)";

const RULES = [
  ["greet_how", new RegExp(`^${GREETING}${NAME} ${HOW}$`)],
  ["how", new RegExp(`^${HOW}$`)],
  ["greet", new RegExp(`^${GREETING}${NAME}$`)],
  ["thanks", /^(thanks?( you)?( so much| a lot)?|thank u|thx|ty|tysm|appreciate (it|that)|thanks medcheck)$/],
  ["bye", /^(bye+|goodbye|good night|gn|see (you|ya)( later)?|cya|later|talk (to you )?later|ttyl)$/],
  ["who", new RegExp(`^(who are (you|u)|what are (you|u)|what('?s| is) (medcheck|this( app)?)|what('?s| is) your name|who('?s| is) ${NAME_.toLowerCase()}|what can (you|u) do|what do (you|u) do|how does (this|it|medcheck) work|help|help me|what should i ask)$`)],
  ["fact", /^((tell|give|show) me (a |another |one more )?(health |fun |random )?fact|(a |another |one more )?(health |fun |random )?fact( please)?|another( one)?|one more|more facts?|surprise me|tell me something( interesting| cool)?|i want (a|to know a) fact|i('?d| would) like a fact|teach me something)$/],
  ["yes", /^(yes+|yeah+|yep|yup|ya|ye|sure|ok sure|okay sure|yes please|sure why not|why not|definitely|of course|go ahead|i do)$/],
  ["no", /^(no+|nah|nope|no thanks|no thank you|not really|not now|maybe later|im good|i'?m good)$/],
  ["ack", /^(ok+|okay|k|kk|cool|nice|great|awesome|lol+|haha+|wow+|interesting|got it|oh|ohh+|i see|makes sense|neat|good to know|true|fair)$/],
  ["nice", /^(you'?re (so )?(cool|awesome|great|nice|smart|the best)|good bot|i love (you|u|this( app)?)|love (it|this( app)?)|this is (cool|awesome|great))$/],
  ["down", /^(i'?m|i am|i feel|feeling|im feeling|i'?m feeling) (so |really |kinda |a bit |pretty )?(sad|down|stressed|lonely|depressed|anxious|upset|tired|bored)$|^(having a|i'?m having a|i had a) (bad|rough|hard) day$/],
];

const OFFERS = [
  { label: "Tell me a fact", action: "fact" },
  { label: "Check a claim", action: "check" },
];

// A claim check with a friendly nudge, shared with the server (claim-check.js).
export { looksLikeClaim, claimProblem } from "./claim-check.js";
export const NOT_A_CLAIM_TEXT = 'Type the whole health claim you\'ve heard, like "Does sugar make kids hyperactive?", and I\'ll check it.';

/** Lowercase, keep letters, digits, spaces and apostrophes, and drop a closing "please". */
export function normalizeTalk(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function kindOf(text) {
  for (const [kind, re] of RULES) if (re.test(text)) return kind;
  return null;
}

function hello(now) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return "Good morning!";
  if (h >= 12 && h < 17) return "Good afternoon!";
  if (h >= 17 && h < 22) return "Good evening!";
  return "Hi there!";
}

const pick = (list, rand) => list[Math.floor(rand() * list.length) % list.length];

/** A claim the team already checked with a clear answer, one this chat hasn't shown yet. */
export function pickFact(topics, seen = [], rand = Math.random) {
  const clear = (topics || []).filter((t) => t && (t.verdict === "strong" || t.verdict === "contradicts"));
  const fresh = clear.filter((t) => !seen.includes(t.id));
  const pool = fresh.length ? fresh : clear;
  return pool.length ? pick(pool, rand) : null;
}

function fact(topics, seen, rand) {
  const topic = pickFact(topics, seen, rand);
  if (!topic) {
    return { kind: "chat", text: "I don't have a checked fact to share yet. You can still ask me about any health claim you've heard.", offers: [] };
  }
  if (topic.checkedBy === "ai_checker") {
    const text = topic.verdict === "contradicts" ? "Here's a popular one that the research doesn't back up. An AI summarized it:" : "Here's one the research backs up. An AI summarized it:";
    return { kind: "fact", text, topic, offers: [{ label: "Another fact", action: "fact" }, { label: "Check a claim", action: "check" }] };
  }
  const intro = topic.verdict === "contradicts"
    ? pick(["Here's a myth our team checked. A lot of people believe this one:", "Here's a popular one that the research doesn't back up:"], rand)
    : pick(["Here's one our team checked, and this one holds up:", "Here's a fact our team checked against the research:"], rand);
  return { kind: "fact", text: intro, topic, offers: [{ label: "Another fact", action: "fact" }, { label: "Check a claim", action: "check" }] };
}

/**
 * Returns a reply for small talk, or null when the message should go through the claim check.
 * options.lastOffered: the previous reply offered a fact, so "yes" means "tell me one".
 * A greeting in front of a real question ("hi, does coffee stunt growth?") comes back as
 * { kind: "greet_then", text, rest } so the question is still checked as usual.
 */
export function smallTalk(raw, { topics = [], seen = [], lastOffered = false, now = new Date(), rand = Math.random } = {}) {
  if (CRISIS.test(String(raw || ""))) return { kind: "crisis", text: CRISIS_MESSAGE, offers: [] };
  // Chest pain, a possible overdose and so on: the numbers come before any search or sign-in prompt.
  if (isEmergency(raw)) return { kind: "crisis", text: EMERGENCY_MESSAGE, offers: [] };
  const text = normalizeTalk(raw);
  if (!text) return null;
  const kind = kindOf(text);

  switch (kind) {
    case "greet":
      return {
        kind: "chat",
        text: `${hello(now)} I'm ${NAME_}, your friendly health myth-buster here at MedCheck. Heard something about health and wondering if it's true? Tell me and I'll dig into the research with you. Or I can share a fun fact our team has checked. What sounds good?`,
        offers: OFFERS,
      };
    case "greet_how":
    case "how":
      return {
        kind: "chat",
        text: `${kind === "greet_how" ? `${hello(now)} ` : ""}I'm doing great, thanks for asking! I've been reading studies all day, which is my favorite thing. Want to hear a fact, or is there something you've heard that I can check for you?`,
        offers: OFFERS,
      };
    case "thanks":
      return { kind: "chat", text: pick(["You're welcome! Want another fact, or is there a claim you'd like me to check?", "Happy to help! Anything else you've heard that you want checked?", "Anytime! I love this stuff. Got another one for me?"], rand), offers: OFFERS };
    case "bye":
      return { kind: "chat", text: "Bye for now! Come back any time you hear a health claim that sounds a little too good (or too scary) to be true.", offers: [] };
    case "who":
      return {
        kind: "chat",
        text: `I'm ${NAME_}, MedCheck's guide. Tell me a health claim you've heard, like "Does cracking your knuckles cause arthritis?", and I'll show you our rating if MedCheck has already checked it. If not, MedCheck's own code finds real studies on PubMed and health pages from MedlinePlus, with links so you can read them yourself. I never make up sources. I can't diagnose anything or give medical advice, so for that please talk to a doctor.`,
        offers: OFFERS,
      };
    case "fact":
      return fact(topics, seen, rand);
    case "yes":
      return lastOffered ? fact(topics, seen, rand) : { kind: "chat", text: "Great! Would you like a health fact, or do you have a claim for me to check?", offers: OFFERS };
    case "no":
      return { kind: "chat", text: "No problem! Just type a health claim whenever you want me to check one.", offers: [] };
    case "ack":
      return { kind: "chat", text: pick(["Right? Want another fact, or is there a claim you'd like me to check?", "Glad that was useful! Want another fact, or something to check?"], rand), offers: OFFERS };
    case "nice":
      return { kind: "chat", text: "Aw, thank you, that made my day! Want to hear a fact, or check a claim?", offers: OFFERS };
    case "down":
      return {
        kind: "chat",
        text: "I'm sorry you're feeling that way, and I'm glad you told me. I'm just a health claim checker, so talking with a friend, family member or someone you trust can help much more than I can. If you ever feel unsafe, you can call or text 988 any time.",
        offers: [],
      };
    default:
      break;
  }

  // "Hi, does coffee stunt growth?": greet back, then check the rest as usual.
  const lead = new RegExp(`^${GREETING}${NAME}( ${HOW})? (.+)$`).exec(text);
  if (lead) {
    const words = String(raw).trim().split(/\s+/);
    const greetWords = text.split(" ").length - lead[lead.length - 1].split(" ").length;
    const rest = words.slice(greetWords).join(" ").replace(/^[^A-Za-z0-9]+/, "");
    if (rest.split(/\s+/).length >= 3) return { kind: "greet_then", text: `${hello(now)} Ooh, good question. Let me look into that for you.`, rest };
  }
  return null;
}
