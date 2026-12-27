// Words that mean someone may be in danger. Plain code, no AI. One list, shared by the app
// (small-talk.js, before the sign-in prompt) and the server (api/_lib/safety.ts), so the two
// can't drift apart. Add to it whenever something slips through.
// Phones type a curly apostrophe (can’t), so both kinds are allowed.
const EMERGENCY = new RegExp(
  "\\b(overdos\\w*|suicid\\w*|kill (my|him|her|them)sel(f|ves)|end my life|want to die|self[- ]?harm|cutting myself" +
    "|(can['’]?t|can ?not|unable to) breathe|chest pains?|(my|his|her|their) chest (really )?(hurts?|is hurting|is tight|feels tight)" +
    "|stroke symptoms|having a (stroke|heart attack|seizure)|seizure now|poison\\w*|swallowed|anaphyla\\w*" +
    "|(took|taken|ate|eaten) too (many|much) (\\w+ )?(pills?|tablets?|capsules?|medicines?|medications?|meds|tylenol|ibuprofen|gummies))",
  "i",
);

export const EMERGENCY_MESSAGE =
  "If this is an emergency, call 911. For thoughts of suicide or self-harm, call or text 988. " +
  "For a possible poisoning, call Poison Help at 1-800-222-1222. MedCheck can't help with emergencies.";

/** @param {unknown} text */
export function isEmergency(text) {
  return EMERGENCY.test(String(text ?? ""));
}
