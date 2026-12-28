// Review > New claims: which prepared claims are still to add, and adding or rejecting one.
// Plain code, no AI. "Add many" runs on the server (api/_lib/bulk-new.ts).
import { NEW_CLAIMS } from "./new-claims.js";
import { draftContent, publishAsTeam } from "./paused-claims.js";

const ok = ({ data, error }) => { if (error) throw error; return data; };
const plain = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The database rows that mean a prepared claim is already handled: any claim, or any draft (a rejected one too). */
export async function handledClaims(db) {
  const [claims, drafts] = await Promise.all([
    db.from("claims").select("id, claim").limit(10000).then(ok),
    db.from("claim_drafts").select("claim_id, content->>claim").limit(10000).then(ok),
  ]);
  return new Set([...claims.flatMap((c) => [c.id, plain(c.claim)]), ...drafts.flatMap((d) => [d.claim_id, plain(d.claim)])]);
}

/** The prepared claims nobody has added or rejected, in the shape the claim card reads.
 * @param {Set<string>} handled @param {any[]} [all] */
export const stillToAdd = (handled, all = NEW_CLAIMS) =>
  all.filter((c) => !handled.has(c.id) && !handled.has(plain(c.claim)))
    .map((c) => ({ ...c, sources: c.sources.map((s, position) => ({ ...s, position })) }));

async function mustBeNew(db, row) {
  if (!stillToAdd(await handledClaims(db), [row]).length) throw new Error("Someone else already handled this claim. Refresh the list.");
}

/** Adds one claim, with any edits. A person read it, so it shows as checked by the team. */
export async function addOne(db, row, edits, note) {
  await mustBeNew(db, row);
  return publishAsTeam(db, row.id, draftContent(row, edits), note, "Added. It's in the app now.");
}

/** Keeps a claim out of the list for the whole team. It's saved as a rejected draft. */
export async function rejectOne(db, row) {
  await mustBeNew(db, row);
  ok(await db.from("claim_drafts").insert({ claim_id: row.id, content: draftContent(row), origin: "ai", status: "rejected" }));
}

/** Takes back rejectOne. */
export async function unreject(db, row) {
  ok(await db.from("claim_drafts").delete().eq("claim_id", row.id).eq("status", "rejected"));
}
