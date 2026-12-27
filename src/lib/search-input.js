// Tidies what lands in the search box: people paste whole posts and links, not only claims.
export const MAX_SEARCH = 200; // what the search server accepts

/** Pasted text on one line, short enough to search. */
export function tidyPaste(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH).trim();
}

/** Only a web address and nothing else. MedCheck can't open links, so the page asks for the claim itself. */
export function isLink(text) {
  return /^(https?:\/\/|www\.)\S+$/i.test(String(text || "").trim());
}
