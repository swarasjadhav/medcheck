// "Follow this claim" is Save. When a saved claim is reviewed again, a note says so the next time the
// person opens MedCheck. What they have already seen is kept on this device only.
const KEY = "medcheck.seen-updates.v1";

export function readSeen(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function markSeen(topics, storage = globalThis.localStorage) {
  const seen = { ...readSeen(storage) };
  for (const t of topics) if (t?.publishedAt) seen[t.id] = { at: t.publishedAt, verdict: t.verdict };
  try {
    storage?.setItem(KEY, JSON.stringify(seen));
  } catch {
    // Storage full or blocked: the note may show again.
  }
  return seen;
}

/** Saved claims published again since the person last saw them. A claim seen for the first time isn't news. Pure. */
export function updatedClaims(topics, savedIds, seen) {
  return savedIds.flatMap((id) => {
    const t = topics.find((x) => x.id === id), last = seen[id];
    if (!t?.publishedAt || !last || Date.parse(t.publishedAt) <= Date.parse(last.at)) return [];
    return [{ topic: t, ratingChanged: last.verdict !== t.verdict }];
  });
}
