// Volunteers (for example HOSA students) research claims and submit them for the team to review.
// Each claim the team approves counts as 30 minutes of volunteer time.
// The database enforces the rules (supabase/migrations/0007_answers_and_volunteers.sql): a
// submission always goes to the review queue, and volunteers can't approve or publish their own.
import { callApi } from "./api.js";
import { supabase } from "./supabase.js";
import { claimSlug } from "./volunteer-form.js";

export { MINUTES_PER_APPROVED_CLAIM, buildSubmission, claimSlug, hoursCsv } from "./volunteer-form.js";

const trimmed = (v) => String(v ?? "").trim();

export async function myVolunteerRow(userId) {
  const { data, error } = await supabase.from("volunteers").select("display_name, school, status, created_at").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Couldn't load your volunteer details. Please try again.");
  return data;
}

export async function joinVolunteers({ displayName, school }) {
  const name = trimmed(displayName);
  const sch = trimmed(school);
  if (name.length < 1 || name.length > 80) throw new Error("Write your name in up to 80 characters.");
  if (sch.length < 1 || sch.length > 120) throw new Error("Write your school in up to 120 characters.");
  const { error } = await supabase.from("volunteers").insert({ display_name: name, school: sch });
  if (error) throw new Error("Couldn't send your request. Please try again.");
}

export async function checkPmids(pmids) {
  return callApi("check-sources", { pmids });
}

export async function submitClaim(content) {
  const { error } = await supabase.from("claim_drafts").insert({
    claim_id: claimSlug(content.claim), content, origin: "volunteer", status: "in_review",
  });
  if (error) throw new Error("Couldn't submit your claim. Please try again.");
}

export async function mySubmissions(userId) {
  const { data, error } = await supabase
    .from("claim_drafts")
    .select("id, claim_id, content, status, created_at, draft_reviews(decision, note)")
    .eq("origin", "volunteer").eq("created_by", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Couldn't load your submissions.");
  return data || [];
}
