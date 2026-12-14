// "Tell me when it's ready": claims a person asked about that are waiting for a MedCheck team
// member to approve the AI's draft. Kept on this device only (no account or database needed).
// A claim is ready once it appears in the published claims list under the id the server gave
// for its draft. If the team doesn't approve it, it never appears, so the person can stop waiting.
const KEY = "medcheck.waiting.v1";
const ID = /^[a-z0-9-]{1,80}$/;

export function readWaiting(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((w) => w && ID.test(w.claimId) && typeof w.claim === "string") : [];
  } catch {
    return [];
  }
}

function write(list, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the request lasts until the page closes.
  }
  try {
    globalThis.dispatchEvent?.(new Event("medcheck-waiting"));
  } catch {
    // No window (tests): fine.
  }
  return list;
}

/** Adds a claim to wait for. Returns false for an id the app can't use. */
export function addWaiting(claimId, claim, storage = globalThis.localStorage, now = Date.now()) {
  if (!ID.test(String(claimId || ""))) return false;
  const list = readWaiting(storage).filter((w) => w.claimId !== claimId);
  write([...list, { claimId, claim: String(claim || "").slice(0, 300), askedAt: new Date(now).toISOString() }].slice(-20), storage);
  return true;
}

export function removeWaiting(claimId, storage = globalThis.localStorage) {
  return write(readWaiting(storage).filter((w) => w.claimId !== claimId), storage);
}

export function isWaiting(claimId, storage = globalThis.localStorage) {
  return readWaiting(storage).some((w) => w.claimId === claimId);
}

/** The waiting claims that are now published, each with its claim. */
export function readyClaims(waiting, topics) {
  const byId = new Map(topics.map((t) => [t.id, t]));
  return waiting.filter((w) => byId.has(w.claimId)).map((w) => ({ ...w, topic: byId.get(w.claimId) }));
}
