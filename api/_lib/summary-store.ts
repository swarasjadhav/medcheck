// Where the short summaries (summary.ts) are kept, so the same question is never paid for twice. They
// share the ai_drafts table, which already exists, under a key that starts with "summary:". No row says
// who asked.
import type { SupabaseClient } from "@supabase/supabase-js";
import { questionKey } from "./same-question.js";
import type { SavedSummary, ShortSummary } from "./summary.js";

/** Research moves on, so a summary is written again after this long. */
export const KEEP_DAYS = 180;
const PREFIX = "summary:";
/** For words that shouldn't be kept, because they were about someone. Never matched by a later search. */
const PRIVATE_KEY = `${PREFIX}(not kept)`;
const PRIVATE_TEXT = "(A question about someone. The words weren't kept.)";
const since = () => new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();

export async function savedSummary(admin: SupabaseClient, key: string): Promise<SavedSummary | "reported" | null> {
  const { data } = await admin.from("ai_drafts").select("id, result, created_at").eq("normalized_claim", PREFIX + key)
    .gte("created_at", since()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  // One open report hides it. "Fixed" in Review > Reports means write a new one; "No change needed" shows it again.
  const { data: reports, error } = await admin.from("content_reports").select("status").eq("ai_draft_id", data.id).limit(1000);
  if (error || reports?.some((r) => r.status === "new")) return "reported";
  if (reports?.some((r) => r.status === "fixed")) return null;
  return { id: data.id, summary: data.result as ShortSummary, written_at: data.created_at };
}

export async function saveSummary(admin: SupabaseClient, claim: string | null, key: string | null, summary: ShortSummary, cost: number): Promise<string | null> {
  const { data } = await admin.from("ai_drafts").insert({
    user_id: null, claim_text: claim ?? PRIVATE_TEXT, normalized_claim: key === null ? PRIVATE_KEY : PREFIX + key, result: summary, est_cost_usd: cost,
  }).select("id").single();
  // Nothing is kept past its use.
  await admin.from("ai_drafts").delete().like("normalized_claim", `${PREFIX}%`).lt("created_at", since());
  return data?.id ?? null;
}

/** Adds a searched claim to Review > Requests, once, with no account attached. */
export async function requestOnce(admin: SupabaseClient, claim: string): Promise<void> {
  const { data } = await admin.from("claim_requests").select("claim_text").order("created_at", { ascending: false }).limit(2000);
  const key = questionKey(claim);
  if ((data ?? []).some((r) => questionKey(String(r.claim_text)) === key)) return;
  await admin.from("claim_requests").insert({ user_id: null, claim_text: claim });
}

/** The claims, out of these, that someone who agreed to Claude typed and Claude already summarized. */
export async function alreadySummarized(admin: SupabaseClient, claims: string[]): Promise<Set<string>> {
  if (!claims.length) return new Set();
  const { data } = await admin.from("ai_drafts").select("claim_text").like("normalized_claim", `${PREFIX}%`).in("claim_text", claims).limit(1000);
  return new Set((data ?? []).map((r) => String(r.claim_text)));
}
