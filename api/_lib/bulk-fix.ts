// "Fix and approve many" in Review > Paused claims. The screen sends only claim ids. The new words and
// sources come from src/lib/paused-suggestions.js, so nobody can send their own text through here.
// Each claim must still be paused and exactly as it was when the suggestion was written. It goes back
// marked "ai_checker" (Summarized by AI), because no person checked it one by one. No AI is used.
import type { SupabaseClient } from "@supabase/supabase-js";
import { bulkLists, fingerprint, fixedParts, NEEDS_MORE, suggestionFor } from "../../src/lib/bulk-approve.js";
import type { Source } from "../../src/lib/source-edit.js";
import { ORIGINALS } from "./paused-originals.js";

export type ClaimText = {
  claim: string; verdict: string; short: string; explanation: string; limitations: string; would_change: string;
  caution: string | null; sources: Source[];
};
export type BulkResult = { done: string[]; skipped: { id: string; why: string }[] };

const COLUMNS = "id, claim, verdict, short, explanation, limitations, would_change, caution, status, checked_by, revision, sources(position, title, publisher, year, url, pmid, study_type)";
export const MAX_IDS = 60;
const AT_ONCE = 4;

const ok = <T>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };

/** Writes a claim's words and sources while it's paused, so nobody ever sees it half changed. */
async function write(db: SupabaseClient, id: string, c: Omit<ClaimText, "claim">) {
  const { sources, ...words } = c;
  const rows = ok(await db.from("claims").update({ ...words, caution: words.caution || null }).eq("id", id).eq("status", "paused").eq("checked_by", "ai_checker").select("id"));
  if (!rows?.length) throw new Error("Someone else just changed this claim.");
  ok(await db.from("sources").delete().eq("claim_id", id));
  ok(await db.from("sources").insert(sources.map((s, position) => ({ claim_id: id, position, title: s.title, publisher: s.publisher ?? null, year: s.year ?? null, url: s.url, pmid: s.pmid ?? null, study_type: s.study_type ?? null }))));
}

async function setStatus(db: SupabaseClient, id: string, from: string, to: string, extra: Record<string, unknown> = {}) {
  const rows = ok(await db.from("claims").update({ status: to, ...extra }).eq("id", id).eq("status", from).eq("checked_by", "ai_checker").select("id"));
  if (!rows?.length) throw new Error("Someone else just changed this claim.");
}

const original = (id: string) => { const { claim: _claim, ...rest } = ORIGINALS[id]; return rest; };

async function fixOne(db: SupabaseClient, row: any): Promise<string | null> {
  if (row?.status !== "paused") return "It isn't paused any more.";
  if (!bulkLists([row]).fix.length || !Object.hasOwn(ORIGINALS, row.id)) return "It has changed since the fix was written, so read it on its own.";
  const open = ok(await db.from("claim_drafts").select("id").eq("claim_id", row.id).in("status", ["editing", "in_review"]).limit(1));
  if (open?.length) return "It has a draft waiting under Drafts.";
  try {
    await write(db, row.id, fixedParts(row, suggestionFor(row)) as Omit<ClaimText, "claim">);
    await setStatus(db, row.id, "paused", "published", { revision: (row.revision ?? 1) + 1, published_at: new Date().toISOString() });
    return null;
  } catch (e) {
    console.error("bulk fix failed", row.id, e);
    // Still paused, so put the old words back and leave it for a person.
    await write(db, row.id, original(row.id)).catch((err) => console.error("bulk fix: could not restore", row.id, err));
    return "It couldn't be saved. It's still paused.";
  }
}

async function undoOne(db: SupabaseClient, row: any): Promise<string | null> {
  const before = Object.hasOwn(ORIGINALS, row?.id) ? { ...ORIGINALS[row.id], id: row.id, sources: ORIGINALS[row.id].sources.map((s, position) => ({ ...s, position })) } : null;
  const s = before && suggestionFor(before);
  if (!before || !s) return "It wasn't changed here.";
  const after = { ...before, ...fixedParts(before, s) };
  const now = fingerprint(row);
  const fixed = now === fingerprint({ ...after, sources: after.sources.map((x: Source, position: number) => ({ ...x, position })) });
  if (row.status === "paused" && now === s.was) return null; // already undone
  if (!fixed || row.checked_by !== "ai_checker" || !["published", "paused"].includes(row.status)) return "It has changed since, so it was left alone.";
  try {
    if (row.status === "published") await setStatus(db, row.id, "published", "paused");
    await write(db, row.id, original(row.id));
    return null;
  } catch (e) {
    console.error("bulk undo failed", row.id, e);
    return "It couldn't be undone. Try again.";
  }
}

/** Applies, or takes back, the suggested fixes for these claims. */
export async function bulkFix(db: SupabaseClient, raw: unknown, undo = false): Promise<BulkResult> {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string"))].slice(0, MAX_IDS);
  if (!ids.length) throw new Error("Pick at least one claim.");
  if (!undo) {
    const settings = ok(await db.from("review_settings").select("required_approvals").maybeSingle()) as { required_approvals: number } | null;
    if ((settings?.required_approvals ?? 1) > 1) throw new Error(NEEDS_MORE);
  }
  const rows = new Map<string, any>((ok(await db.from("claims").select(COLUMNS).in("id", ids)) ?? []).map((r: any) => [r.id, r]));
  const out: BulkResult = { done: [], skipped: [] };
  const queue = [...ids];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const row = rows.get(id);
      const why = row ? await (undo ? undoOne : fixOne)(db, row).catch((e) => { console.error("bulk fix", id, e); return "It couldn't be saved."; }) : "It wasn't found.";
      if (why) out.skipped.push({ id, why }); else out.done.push(id);
    }
  }));
  return out;
}
