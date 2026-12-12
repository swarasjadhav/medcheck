// The team asked for no em dashes anywhere in MedCheck's text. The AI is told not to use them;
// this replaces any that slip through, before anything is checked, saved or shown.
// Same rules as src/lib/no-dashes.js (used by the volunteer form); tests keep them in step.

/** Replaces em dashes (and spaced en dashes) with a comma. Number ranges like 2010–2025 are kept. */
export function noDashes(text: string): string;
export function noDashes<T>(text: T): T;
export function noDashes(text: unknown): unknown {
  if (typeof text !== "string") return text;
  return text
    .replace(/\s*[\u2014\u2015]+\s*/g, ", ")   // em dash or horizontal bar, spaced or not
    .replace(/\s+\u2013\s+/g, ", ")             // a spaced en dash used as a dash
    .replace(/^\s*,\s*/, "")                    // a dash at the very start
    .replace(/,\s*([.,;:!?)])/g, "$1")          // a dash right before other punctuation
    .replace(/\s*,\s*$/, "");                   // a dash at the very end
}
