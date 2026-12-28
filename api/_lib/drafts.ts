// Saving an agent draft for the team. It waits in the team's review queue until a team member
// approves it (publish_draft in the database), except: the nightly job with AI_CRON_AUTO_PUBLISH on
// (api/_lib/draftjob.ts), and a person's search with AI_SEARCH_AUTO_PUBLISH on
// (autoPublish below), when the draft passed every check and the database allows it.
// Used by api/team-draft.ts, api/ai-answer.ts, api/cron-draft.ts and scripts/draft-claims.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftToContent } from "./agent.js";
import type { RatedDraft } from "./evidence-draft.js";
import type { CheckResult } from "./verify.js";

export function slugify(text: string): string {
  const s = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s || "claim").slice(0, 70).replace(/-+$/g, "");
}

/** A web address for a new claim that no claim or open draft about something else is using. */
export async function freeClaimId(admin: SupabaseClient, claimText: string): Promise<string> {
  let claimId = slugify(claimText);
  for (let n = 2; n < 50; n++) {
    const [{ data: c }, { data: dr }] = await Promise.all([
      admin.from("claims").select("id").eq("id", claimId).maybeSingle(),
      admin.from("claim_drafts").select("id").eq("claim_id", claimId).neq("status", "rejected").limit(1).maybeSingle(),
    ]);
    if (!c && !dr) break;
    claimId = `${slugify(claimText).slice(0, 66)}-${n}`;
  }
  return claimId;
}

export type SavedDraft = {
  draftId: string;
  claimId: string;
  checkPassed: boolean;
};

/** Saves a finished agent draft as a claim_draft waiting for a team member's review. Never publishes it. */
export async function saveAgentDraft(
  admin: SupabaseClient, claimText: string, d: RatedDraft, check: CheckResult,
  opts: { claimId?: string; createdBy?: string | null; startedBy?: string; extra?: Record<string, unknown>; costUsd?: number } = {},
): Promise<SavedDraft> {
  const claimId = opts.claimId ?? await freeClaimId(admin, claimText);
  const checkPassed = check.pass;
  const { data, error } = await admin.from("claim_drafts").insert({
    claim_id: claimId,
    content: draftToContent(claimText, d, claimId, { pass: check.pass, reasons: check.reasons, checkerRating: check.checkerRating, ...(check.fixed ? { fixed: true } : {}) }),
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
      ...(check.fixed ? { fixed: true } : {}),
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

/** Whether claims people search are added to MedCheck at once when they pass every check
 *  (Vercel setting AI_SEARCH_AUTO_PUBLISH). Off unless "true": until the benchmark shows the ratings
 *  are good enough, a person approves each one. The
 *  database must allow it too: auto_publish_ai_draft refuses unless the AI switch is on with a passed
 *  accuracy test, the claim is a general health claim, the AI double-check passed, and it wouldn't
 *  overwrite a claim a person reviewed. Published claims are labeled "Summarized by AI" and pause
 *  after 2 reports. */
export const searchAutoPublishOn = () => (process.env.AI_SEARCH_AUTO_PUBLISH ?? "").trim().toLowerCase() === "true";

/** Publishes a draft that passed the AI double-check, if the database allows it. True if published. */
export async function autoPublish(admin: SupabaseClient, draftId: string): Promise<boolean> {
  const { error } = await admin.rpc("auto_publish_ai_draft", { p_draft: draftId });
  return !error;
}
