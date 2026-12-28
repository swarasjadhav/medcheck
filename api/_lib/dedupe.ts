// Skips claims MedCheck already has, so the AI never pays to draft the same claim twice.
// Matches on the claim's words (case and punctuation ignored) and on its web address (slug).
import type { SupabaseClient } from "@supabase/supabase-js";
import { slugify } from "./drafts.js";
import { normalizeClaim } from "./safety.js";

export type Known = { texts: Set<string>; slugs: Set<string> };

/** Every published claim and every draft that wasn't rejected. */
export async function knownClaims(admin: SupabaseClient): Promise<Known> {
  const [{ data: claims }, { data: drafts }, { data: answers }] = await Promise.all([
    admin.from("claims").select("id, claim, aliases").limit(10000),
    admin.from("claim_drafts").select("claim_id, content").neq("status", "rejected").limit(10000),
    // Questions the AI already tried in the last 30 days, answered or not.
    // Short summaries (summary-store.ts) aren't drafts, so they don't stop a claim being drafted.
    admin.from("ai_drafts").select("normalized_claim").not("normalized_claim", "like", "summary:%")
      .gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(10000),
  ]);
  const texts = new Set<string>();
  const slugs = new Set<string>();
  for (const c of claims ?? []) {
    slugs.add(c.id);
    texts.add(normalizeClaim(String(c.claim ?? "")));
    for (const a of (c.aliases as string[] | null) ?? []) texts.add(normalizeClaim(a));
  }
  for (const d of drafts ?? []) {
    slugs.add(d.claim_id);
    texts.add(normalizeClaim(String((d.content as { claim?: string })?.claim ?? "")));
  }
  for (const a of answers ?? []) texts.add(String(a.normalized_claim));
  texts.delete("");
  return { texts, slugs };
}

export function isKnown(k: Known, text: string): boolean {
  return k.texts.has(normalizeClaim(text)) || k.slugs.has(slugify(text));
}

/** Remember a claim as soon as it's drafted, so a batch doesn't draft it twice. */
export function remember(k: Known, text: string) {
  k.texts.add(normalizeClaim(text));
  k.slugs.add(slugify(text));
}
