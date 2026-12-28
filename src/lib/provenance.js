// Who stands behind a claim's words. AI-written claims are always labeled, everywhere they show.
// `kind` is "team" (a person wrote or checked it) or "ai" (no person has reviewed it).
export function provenance(topic) {
  if (topic.checkedBy === "ai_checker") return { kind: "ai", label: "Summarized by AI", short: "Summarized by AI" };
  if (topic.aiAssisted) return { kind: "team", label: "Drafted with AI help, checked by the MedCheck team", short: "AI draft, team checked" };
  return { kind: "team", label: "Reviewed by the MedCheck student team", short: "Team reviewed" };
}
