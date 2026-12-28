// Who stands behind a claim's words, and where it is in review. AI-written claims are always labeled,
// everywhere they show. `kind` is "team" (a person wrote or checked it) or "ai" (no person has reviewed it).
export function provenance(topic) {
  if (topic.checkedBy === "ai_checker") return { kind: "ai", status: "Under review", label: "Under review: summarized by AI", short: "Under review, AI summary" };
  if (topic.aiAssisted) return { kind: "team", status: "Team reviewed", label: "Drafted with AI help, checked by the MedCheck team", short: "AI draft, team reviewed" };
  return { kind: "team", status: "Team reviewed", label: "Reviewed by the MedCheck student team", short: "Team reviewed" };
}

// What each status means. Shown in the review record on a claim's page.
export const STATUS_MEANS = {
  "Under review": "An AI summarized the sources, and no one on our team has checked it line by line yet. Read the sources before you rely on it.",
  "Team reviewed": "Someone on the MedCheck student team approved it. We're students, not doctors, so this isn't medical certification.",
  Updated: "Its rating has changed since it was first added. The history below shows when.",
};

/** The status on a claim's page. `history` is what changed over time, newest first. */
export function reviewStatus(topic, history = []) {
  const { status } = provenance(topic);
  const changed = history.find((h) => h.kind === "updated" && h.old_verdict && h.new_verdict && h.old_verdict !== h.new_verdict);
  return { status, updated: changed ? changed.created_at : null };
}
