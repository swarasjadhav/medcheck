// What this person searched lately, for the Fact Check and Saved pages. Kept only on this device and
// never sent anywhere. Signing out clears it, like saved claims, for people who share a device.
const KEY = "medcheck.searches.v1";
const MAX = 30;

export function readSearches(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((s) => s && typeof s.text === "string") : [];
  } catch {
    return [];
  }
}

function write(list, storage) {
  try {
    storage?.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full or blocked: searching still works, it just isn't remembered
  }
  return list;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Pure: the list with one search added on top. Searching happens while typing, so a search the
 *  person was still typing ("does coffee st") is replaced by the finished one. */
export function withSearch(list, text, at = new Date().toISOString()) {
  const clean = String(text || "").trim().slice(0, 200);
  if (clean.length < 3) return list;
  const [last, ...rest] = list;
  const stillTyping = last && clean.toLowerCase().startsWith(last.text.toLowerCase());
  return [{ text: clean, at }, ...(stillTyping ? rest : list).filter((s) => !same(s.text, clean))].slice(0, MAX);
}

export const addSearch = (text, storage = globalThis.localStorage) => write(withSearch(readSearches(storage), text), storage);
export const removeSearch = (text, storage = globalThis.localStorage) => write(readSearches(storage).filter((s) => !same(s.text, text)), storage);
export const clearSearches = (storage = globalThis.localStorage) => write([], storage);
