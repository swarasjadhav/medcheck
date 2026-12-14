// Saving an agent draft for the team. An AI draft is never published by code: it waits in the
// team's review queue until a team member approves it (publish_draft in the database). The one
// exception is the nightly job with AI_CRON_AUTO_PUBLISH on (api/_lib/draftjob.ts).
// Used by api/team-draft.ts, api/ai-answer.ts, api/submit-claim.ts, api/cron-draft.ts and scripts/draft-claims.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftToContent, type Draft } from "./agent.js";
import type { CheckResult } from "./verify.js";

export function slugify(text: string): string {
  const s = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s || "claim").slice(0, 70).replace(/-+$/g, "");
}

export type SavedDraft = {
  draftId: string;
  claimId: string;
  checkPassed: boolean;
};

/** Saves a finished agent draft as a claim_draft waiting for a team member's review. Never publishes it. */
export async function saveAgentDraft(
  admin: SupabaseClient, claimText: string, d: Draft, check: CheckResult,
  opts: { claimId?: string; createdBy?: string | null; startedBy?: string; extra?: Record<string, unknown>; costUsd?: number } = {},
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
      ...(opts.extra ?? {}),
    },
    // The drafting jobs record the whole claim's cost (draft and check) here, to keep to their own caps.
    est_cost_usd: opts.costUsd ?? check.cost_usd,
  });
  // The team decided (Dec 13) that a person approves every AI rating before anyone sees it, so this
  // never calls auto_publish_ai_draft itself; only the nightly job can, when its own switch is on.
  return { draftId: data.id, claimId, checkPassed };
}
