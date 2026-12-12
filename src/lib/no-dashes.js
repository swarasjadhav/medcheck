// The team asked for no em dashes anywhere in MedCheck's text. Same rules as api/_lib/text.ts.
/** Replaces em dashes (and spaced en dashes) with a comma. Number ranges like 2010–2025 are kept. */
export function noDashes(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/\s*[\u2014\u2015]+\s*/g, ", ")
    .replace(/\s+\u2013\s+/g, ", ")
    .replace(/^\s*,\s*/, "")
    .replace(/,\s*([.,;:!?)])/g, "$1")
    .replace(/\s*,\s*$/, "");
}
