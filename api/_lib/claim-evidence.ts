// The research behind a published claim, for its page: the search, the verdict's reasons, and what
// changed over time. Read-only, and only for claims anyone can already see.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicEvidence } from "./evidence.js";
import { notesFor, type RatingNotes } from "./study-notes.js";
import type { Assessment } from "./verdict.js";

export type ClaimEvidence = {
  status: "evidence";
  assessment?: Assessment; research?: PublicEvidence;
  /** What each study found, and the rule that decided the rating, when they still fit the rating. */
  notes?: RatingNotes;
  history: { kind: string; old_verdict: string | null; new_verdict: string | null; note: string | null; created_at: string }[];
  watch?: { last_checked_at: string | null; next_check_on: string; last_complete: boolean | null };
  /** News on a study this page cites, still being looked at. */
  notices: { kind: string; pmid: string }[];
  new_studies: number;
};

export async function claimEvidence(admin: SupabaseClient, id: string): Promise<ClaimEvidence | null> {
  const { data: claim } = await admin.from("claims").select("id, claim, verdict, status").eq("id", id).maybeSingle();
  if (!claim || claim.status !== "published") return null;
  const [{ data: draft }, { data: drafts }, history, watch, alerts] = await Promise.all([
    admin.from("claim_drafts").select("content").eq("claim_id", id).eq("status", "published").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    // Approving many claims at once saves a new draft without the notes, so older ones are read too.
    admin.from("claim_drafts").select("content").eq("claim_id", id).eq("status", "published").order("created_at", { ascending: false }).limit(5),
    // These tables come with migration 0013. Before it's run they answer with an error, and data is null.
    admin.from("claim_history").select("kind, old_verdict, new_verdict, note, created_at").eq("claim_id", id).order("created_at", { ascending: false }).limit(20),
    admin.from("claim_watch").select("last_checked_at, next_check_on, last_complete").eq("claim_id", id).maybeSingle(),
    admin.from("research_alerts").select("kind, pmid").eq("claim_id", id).in("status", ["new", "redrafted"]),
  ]);
  const ai = (draft?.content as { ai?: { assessment?: Assessment; research?: PublicEvidence } } | null)?.ai;
  // A reviewer who changed the rating overruled the code, so its reasons no longer apply.
  const fits = ai?.assessment && ai.assessment.rating === claim.verdict;
  const notes = notesFor((Array.isArray(drafts) ? drafts : []).map((d) => d.content), claim);
  const open = (alerts.data ?? []) as { kind: string; pmid: string }[];
  return {
    status: "evidence",
    ...(fits ? { assessment: ai!.assessment } : {}), ...(ai?.research ? { research: ai.research } : {}), ...(notes ? { notes } : {}),
    history: history.data ?? [], ...(watch.data ? { watch: watch.data } : {}),
    notices: open.filter((a) => a.kind === "retracted" || a.kind === "concern"),
    new_studies: open.filter((a) => a.kind === "new_study").length,
  };
}
