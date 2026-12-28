// Review > Paused claims: the written suggestion for each claim, and putting many back at once.
// Plain code, no AI and no network. The suggestions are in paused-suggestions.js. A suggestion counts
// only while the claim is word for word what it was written about, so an edited claim never gets an old fix.
import { orderedSources } from "./source-edit.js";
import { SUGGESTIONS } from "./paused-suggestions.js";

/** The parts of a claim a fix can change. */
export const PARTS = ["verdict", "short", "explanation", "limitations", "would_change", "caution"];

/** A short code for a claim's words, rating and sources. Two different versions get different codes.
 * @param {any} row */
export function fingerprint(row) {
  const text = JSON.stringify([row.claim, ...PARTS.map((p) => row[p] || ""), orderedSources(row.sources).map((s) => [s.title, s.url])]);
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = (Math.imul(b, 33) + text.charCodeAt(i)) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** The suggestion for a paused claim, or null when there is none for this version of it.
 * @param {any} row @param {Record<string, any>} [all] */
export function suggestionFor(row, all = SUGGESTIONS) {
  const s = Object.hasOwn(all, row.id) ? all[row.id] : null;
  return s && s.was === fingerprint(row) ? s : null;
}

/** What a fix changes: the edited parts, and the new list of sources. @param {any} row @param {any} s */
export function fixedParts(row, s) {
  const kept = orderedSources(row.sources).filter((x) => !(s.remove || []).includes(x.url));
  return { ...Object.fromEntries(PARTS.map((p) => [p, s.edits?.[p] ?? row[p] ?? ""])), sources: [...(s.add || []), ...kept] };
}

/**
 * The claims each button covers: `approve` goes back as it is, `fix` with its suggested changes.
 * Judgment calls, suggested rejections, and claims changed since are in neither.
 * @param {any[]} rows @param {Record<string, any>} [all] @returns {{ approve: any[], fix: any[] }}
 */
export function bulkLists(rows, all = SUGGESTIONS) {
  const lists = { approve: [], fix: [] };
  for (const row of rows || []) {
    const s = row.status === "paused" && row.checked_by === "ai_checker" ? suggestionFor(row, all) : null;
    if (s && !s.judge && s.do in lists) lists[s.do].push(row);
  }
  return lists;
}

/** Several approvals per claim is a team setting. One person's tap can't stand in for them. */
export const NEEDS_MORE = "The team's settings ask for more than one approval for each claim, so claims can't be approved together.";

const ok = ({ data, error }) => { if (error) throw error; return data; };
const setStatus = async (db, ids, from, to) =>
  (ok(await db.from("claims").update({ status: to }).in("id", ids).eq("status", from).eq("checked_by", "ai_checker").select("id")) || []).map((r) => r.id);

/**
 * Puts paused claims back exactly as they are. They stay marked as AI written and not checked by a
 * person, because only their status changes. The database lets only the team do this.
 * @returns {Promise<string[]>} the ids that went back
 */
export async function approveMany(db, ids) {
  const settings = ok(await db.from("review_settings").select("required_approvals").maybeSingle());
  if ((settings?.required_approvals ?? 1) > 1) throw new Error(NEEDS_MORE);
  return setStatus(db, ids, "paused", "published");
}

/** Takes them out of the app again. A claim the team has reviewed since then is left alone. */
export const undoApproveMany = (db, ids) => setStatus(db, ids, "published", "paused");
