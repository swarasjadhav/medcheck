// "Add many" in Review > New claims. The screen sends only claim ids. The words and sources come from
// src/lib/new-claims.js, so nobody can send their own text through here. Claims about medicines, vaccines,
// supplements and treatments (`readFirst`) are refused: a person has to read each of those.
// Added claims are marked "ai_checker" (Summarized by AI), because no person checked them one by one.
import type { SupabaseClient } from "@supabase/supabase-js";
import { NEEDS_MORE } from "../../src/lib/bulk-approve.js";
import { NEW_CLAIMS } from "../../src/lib/new-claims.js";
import { handledClaims, stillToAdd } from "../../src/lib/new-claims-list.js";
import { MAX_IDS, type BulkResult } from "./bulk-fix.js";

const ok = <T>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };

async function addClaim(db: SupabaseClient, c: any): Promise<string | null> {
  const { sources, readFirst: _r, ...words } = c;
  const today = new Date().toISOString();
  // Saved as paused first, so nobody sees a claim without its sources.
  const { error } = await db.from("claims").insert([{ ...words, caution: words.caution || null, status: "paused", ai_assisted: true, checked_by: "ai_checker", reviewed_on: today.slice(0, 10) }]);
  if (error) { console.error("bulk new: insert failed", c.id, error); return "It couldn't be saved, or someone just added it."; }
  try {
    ok(await db.from("sources").insert(sources.map((s: any) => ({ ...s, claim_id: c.id }))));
    ok(await db.from("claims").update({ status: "published", published_at: today }).eq("id", c.id).eq("status", "paused"));
    return null;
  } catch (e) {
    console.error("bulk new failed", c.id, e);
    await db.from("claims").delete().eq("id", c.id).eq("status", "paused"); // its sources go with it
    return "It couldn't be saved.";
  }
}

/** Adds these prepared claims to the app. */
export async function bulkNew(db: SupabaseClient, raw: unknown): Promise<BulkResult> {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string"))].slice(0, MAX_IDS);
  if (!ids.length) throw new Error("Pick at least one claim.");
  const settings = ok(await db.from("review_settings").select("required_approvals").maybeSingle()) as { required_approvals: number } | null;
  if ((settings?.required_approvals ?? 1) > 1) throw new Error(NEEDS_MORE);
  const open = new Map(stillToAdd(await handledClaims(db)).map((c) => [c.id, c]));
  const out: BulkResult = { done: [], skipped: [] };
  for (const id of ids) {
    const c = open.get(id);
    const why = !NEW_CLAIMS.some((x) => x.id === id) ? "It wasn't found."
      : !c ? "It's already in MedCheck."
      : c.readFirst ? "It's about a medicine or treatment, so a person has to read it first."
      : await addClaim(db, c);
    if (why) out.skipped.push({ id, why }); else out.done.push(id);
  }
  return out;
}
