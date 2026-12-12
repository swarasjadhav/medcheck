// Saving an agent draft for the team, and the optional publish-with-no-person path.
// Used by api/team-draft.ts, api/ai-answer.ts and scripts/draft-claims.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftToContent, type Draft } from "./agent.js";
import type { CheckResult } from "./verify.js";
import { adviceKind } from "./safety.js";

export function slugify(text: string): string {
  const s = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s || "claim").slice(0, 70).replace(/-+$/g, "");
}

export type SavedDraft = {
  draftId: string;
  claimId: string;
  checkPassed: boolean;
  published: "no" | "yes_without_person";
  publishNote?: string;
};

/** Saves a finished agent draft as a claim_draft waiting for review. Never marks it published itself. */
export async function saveAgentDraft(
  admin: SupabaseClient, claimText: string, d: Draft, check: CheckResult,
  opts: { claimId?: string; createdBy?: string | null; autoPublish?: boolean; startedBy?: string } = {},
): Promise<SavedDraft> {
  let claimId = opts.claimId ?? slugify(claimText);
  if (!opts.claimId) {
    // Don't collide with an existing claim or draft that's about something else.
    for (let n = 2; n < 50; n++) {
      const [{ data: c }, { data: dr }] = await Promise.all([
        admin.from("claims").select("id").eq("id", claimId).maybeSingle(),
        admin.from("claim_drafts").select("id").eq("claim_id", claimId).neq("status", "rejected").limit(1).maybeSingle(),
      ]);
      if (!c && !dr) break;
      claimId = `${slugify(claimText).slice(0, 66)}-${n}`;
    }
  }
  const checkPassed = check.pass;
  const { data, error } = await admin.from("claim_drafts").insert({
    claim_id: claimId,
    content: draftToContent(claimText, d, claimId, { pass: check.pass, reasons: check.reasons, checkerRating: check.checkerRating }),
    origin: "ai",
    status: "in_review",
    ai_category: d.category ?? null,
    check_passed: checkPassed,
    created_by: opts.createdBy ?? null,
  }).select("id").single();
  if (error || !data) throw new Error(`Couldn't save the draft: ${error?.message ?? "no row"}`);

  await admin.from("ai_checks").insert({
    draft_id: data.id, claim_text: claimText, passed: check.pass, reasons: check.reasons,
    checker: {
      rating: check.checkerRating ?? null, category: check.checkerCategory ?? null, tokens: check.tokens,
      ...(opts.startedBy ? { started_by: opts.startedBy } : {}),
    },
    est_cost_usd: check.cost_usd,
  });
  const saved: SavedDraft = { draftId: data.id, claimId, checkPassed, published: "no" };
  // Publishing with no person only happens if the team switched it on in review_settings AND
  // recorded a passed accuracy test. The database checks every rule itself; this just asks.
  if (opts.autoPublish !== false && checkPassed && d.category === "general_health_claim" && !adviceKind(claimText)) {
    const { error: pubErr } = await admin.rpc("auto_publish_ai_draft", { p_draft: data.id });
    if (pubErr) saved.publishNote = pubErr.message;
    else saved.published = "yes_without_person";
  }
  return saved;
}
