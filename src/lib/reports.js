// "Report this content" and "Ask the team to check this claim".
import { supabase } from "./supabase.js";

export const REPORT_REASONS = [
  { id: "wrong", label: "Something here is wrong" },
  { id: "outdated", label: "It's out of date" },
  { id: "harmful", label: "It could cause harm" },
  { id: "broken_link", label: "A link doesn't work" },
  { id: "other", label: "Something else" },
];

// The database's own message when someone sends too many (migration 0012).
const LIMIT = "P0429";

export async function sendReport({ claimId = null, aiDraftId = null, reason, details = "" }) {
  if (!supabase) throw new Error("Reporting isn't set up yet. Please email medcheck.contact@gmail.com.");
  const { error } = await supabase.from("content_reports").insert({
    claim_id: claimId,
    ai_draft_id: aiDraftId,
    reason,
    details: details.trim().slice(0, 1000) || null,
  });
  if (error) throw new Error(error.code === LIMIT ? error.message : "Couldn't send your report. Please try again.");
}

export async function requestClaim(text) {
  if (!supabase) throw new Error("Requests aren't set up yet. Please email medcheck.contact@gmail.com.");
  const claim = String(text || "").trim();
  if (claim.length < 5 || claim.length > 200) throw new Error("Please write the claim in 5 to 200 characters.");
  const { error } = await supabase.from("claim_requests").insert({ claim_text: claim });
  if (error) throw new Error(error.code === LIMIT ? error.message : "Please sign in to send a request.");
}
