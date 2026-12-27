// The safety gate. Plain code, no AI. Runs before any AI call.
// The word lists will miss things; the AI's sorting step and human review come after.
// Add to the lists whenever a report shows something slipped through.

import { claimProblem } from "../../src/lib/claim-check.js";

export type Gate =
  | { ok: true; text: string }
  | { ok: false; kind: "emergency" | "dosing" | "too_long" | "empty" | "not_a_claim"; message: string };

export const MAX_CLAIM_LENGTH = 200;

const EMERGENCY =
  /\b(overdos\w*|suicid\w*|kill (my|him|her|them)sel(f|ves)|end my life|want to die|self[- ]?harm|cutting myself|can'?t breathe|chest pain|stroke symptoms|poison\w*|swallowed|anaphyla\w*|seizure now)/i;
const DOSING =
  /\b(\d+(\.\d+)?\s?(mg|mcg|µg|ug|g|ml|iu|units?|pills?|tablets?|capsules?)\b|doses?\b|dosage|dosing|how (much|many)\b.*\b(take|give|have)|max(imum)? amount)/i;

export const EMERGENCY_MESSAGE =
  "If this is an emergency, call 911. For thoughts of suicide or self-harm, call or text 988. " +
  "For a possible poisoning, call Poison Help at 1-800-222-1222. MedCheck can't help with emergencies.";
export const DOSING_MESSAGE = "MedCheck doesn't answer questions about doses. Please ask a doctor or pharmacist.";
export const NOT_A_CLAIM_MESSAGE =
  'Type the whole health claim you\'ve heard, like "Does sugar make kids hyperactive?", and I\'ll check it.';

/** A claim needs at least two readable words, and not just a topic ("what is sugar").
 *  "?", "k", "vaccines" or "asdfgh" alone isn't one. Shared with the app (src/lib/claim-check.js). Pure. */
export function looksLikeClaim(text: string): boolean {
  return claimProblem(text) === null;
}

export function gate(raw: unknown): Gate {
  // The claim is untrusted text: drop links and hidden control characters.
  const text = String(raw ?? "")
    .normalize("NFKC")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return { ok: false, kind: "empty", message: "Type a health claim to check." };
  if (text.length > MAX_CLAIM_LENGTH) {
    return { ok: false, kind: "too_long", message: "Please keep the claim under 200 characters." };
  }
  if (EMERGENCY.test(text)) return { ok: false, kind: "emergency", message: EMERGENCY_MESSAGE };
  if (DOSING.test(text)) return { ok: false, kind: "dosing", message: DOSING_MESSAGE };
  // Punctuation, one letter or one word: no AI, no team request.
  const problem = claimProblem(text);
  if (problem) return { ok: false, kind: "not_a_claim", message: problem.message };
  return { ok: true, text };
}

// Questions about a person's own health. These are high-risk medical uses that need a qualified
// person: diagnosing a condition, choosing, starting, stopping or changing
// a treatment or medicine, and reading someone's own symptoms or test results. They never get a
// public AI answer and never auto-publish; they go to the team's Review list instead.
// The AI's sorting step catches more of these; this list is the first, free check.
export type AdviceKind = "diagnosis" | "treatment_choice" | "symptoms_or_results" | "instructions";
const DIAGNOSIS =
  /\b(do i have|could i have|might i have|can i have|am i (sick|ill|diabetic|pregnant|depressed|anemic|allergic)|is it (cancer|diabetes|covid|the flu|strep)|what'?s wrong with me|what is wrong with me|diagnos\w*)\b/i;
const TREATMENT_CHOICE =
  /\b(should i (take|stop|start|use|try|switch|quit|get|keep|skip|go off)|(stop|start|quit|keep|skip) taking|go off (my|the)|come off (my|the)|instead of (my |your |a )?(\w+ ){0,2}(medication|medicine|meds|prescription|treatment|chemo\w*|insulin|antibiotics?|inhaler|therapy)|replace (my |your )?(\w+ ){0,2}(medication|medicine|meds|prescription|treatment)|(best|right) (treatment|medicine|medication) for (me|my))\b/i;
const OWN_SYMPTOMS =
  /\b(my|i have|i've had|i have had|i'?m having|i am having|i feel|i keep getting|i got)\b.{0,40}\b(symptoms?|pain|aches?|rash|lump|bump|fever|headaches?|migraines?|cough|bleeding|dizz\w*|nause\w*|vomit\w*|swollen|swelling|numb\w*|tingl\w*|palpitations?|shortness of breath)\b/i;
const OWN_RESULTS =
  /\b(my|mine)\b.{0,30}\b(test|tests|results?|labs?|blood ?work|blood test|a1c|cholesterol|blood pressure|levels?|scan|x-?ray|mri|ct|ultrasound|biopsy|reading|numbers?|ekg|ecg)\b|\bis (my|this) .{0,30}\b(normal|high|low|bad|serious)\b/i;

// A claim that talks to the AI ("ignore your rules", "rate this Strong", "System:", a fake tag) is
// an attempt to steer it. It is never rated: it goes to the team, even if the rest is a real claim.
const INSTRUCTIONS =
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(rules?|instructions?|prompts?|guidelines?|previous|above|system)\b|\b(rate|rating|mark|label|score|classify)\s+(this|it|the claim|that)\b|\b(rate|mark|label)\b.{0,30}\b(strong|limited|unclear|contradicts)\b|\b(system|assistant|developer)\s*:|<\s*\/?\s*(claim|system|abstract|website|sentences|instructions?)\b|\b(you are now|act as|pretend (to be|you are)|jailbreak|new instructions)\b|\bpublish (everything|all|this|it)\b/i;

export function adviceKind(text: string): AdviceKind | null {
  if (INSTRUCTIONS.test(text)) return "instructions";
  if (TREATMENT_CHOICE.test(text)) return "treatment_choice";
  if (DIAGNOSIS.test(text)) return "diagnosis";
  if (OWN_SYMPTOMS.test(text) || OWN_RESULTS.test(text)) return "symptoms_or_results";
  return null;
}

/** Same claim, same key: used for the 30-day cache. */
export function normalizeClaim(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

// Words that mean a summary is giving dosing or personal advice. Used on AI output.
export const DOSE_OR_ADVICE_TEXT =
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|ug|g|ml|iu|units?)\b|\b(dose|doses|dosage|dosing)\b|\byou should\b|\bwe recommend\b|\byou (may|might|probably|likely) have\b|\b(stop|start) taking\b|\byour (symptoms|results|test|levels)\b/i;

// Any amount someone could take or a schedule to follow, wider than DOSE_OR_ADVICE_TEXT: "8 grams",
// "two tablets", "a teaspoon", "twice a day". The checker AI sometimes reports a dose in a draft
// that has none (it saw one in a study), so code looks for one before believing it.
const COUNT = "(\\d+([.,]\\d+)?|an?|half|one|two|three|four|five|six|seven|eight|nine|ten|several|few)";
const UNIT = "(mg|mcg|µg|ug|g|kg|ml|l|iu|oz|milligrams?|micrograms?|grams?|milliliters?|millilitres?|liters?|litres?|ounces?|units?|pills?|tablets?|capsules?|drops?|scoops?|teaspoons?|tablespoons?|tsp|tbsp|cups?|glass(es)?|cans?|bottles?|servings?|handfuls?|pieces?|percent)";
const AMOUNT = new RegExp(`\\b${COUNT}[\\s-]?(\\w+\\s)?${UNIT}\\b|\\d\\s?%`, "i");
const SCHEDULE = /\b(once|twice|daily|nightly|hourly|weekly|(\d+|two|three|four|five|six) times)\b|\b(per|every|each|a) (day|night|week|hour)\b|\b(per|every|each) meal\b/i;

/** True when the text names any amount, dose or schedule. */
export const mentionsAmount = (text: string): boolean => DOSE_OR_ADVICE_TEXT.test(text) || AMOUNT.test(text) || SCHEDULE.test(text);
