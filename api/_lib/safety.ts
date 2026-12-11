// The safety gate. Plain code, no AI. Runs before any AI call.
// The word lists will miss things; the AI's sorting step and human review come after.
// Add to the lists whenever a report shows something slipped through.

export type Gate =
  | { ok: true; text: string }
  | { ok: false; kind: "emergency" | "dosing" | "too_long" | "empty"; message: string };

export const MAX_CLAIM_LENGTH = 200;

const EMERGENCY =
  /\b(overdos\w*|suicid\w*|kill (my|him|her|them)sel(f|ves)|end my life|want to die|self[- ]?harm|cutting myself|can'?t breathe|chest pain|stroke symptoms|poison\w*|swallowed|anaphyla\w*|seizure now)/i;
const DOSING =
  /\b(\d+(\.\d+)?\s?(mg|mcg|µg|ug|g|ml|iu|units?|pills?|tablets?|capsules?)\b|doses?\b|dosage|dosing|how (much|many)\b.*\b(take|give|have)|max(imum)? amount)/i;

export const EMERGENCY_MESSAGE =
  "If this is an emergency, call 911. For thoughts of suicide or self-harm, call or text 988. " +
  "For a possible poisoning, call Poison Help at 1-800-222-1222. MedCheck can't help with emergencies.";
export const DOSING_MESSAGE = "MedCheck doesn't answer questions about doses. Please ask a doctor or pharmacist.";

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
  return { ok: true, text };
}

/** Same claim, same key: used for the 30-day cache. */
export function normalizeClaim(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

// Words that mean a summary is giving dosing or personal advice. Used on AI output.
export const DOSE_OR_ADVICE_TEXT =
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|ug|g|ml|iu|units?)\b|\b(dose|doses|dosage|dosing)\b|\byou should\b|\bwe recommend\b/i;
