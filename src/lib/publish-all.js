// "Publish all" on the Drafts tab: which drafts can go out together, and why the rest are skipped.
// Only drafts a team member already approved, with no warning and nobody asking for changes.
// A warning (a failed AI double-check, or a summary that doesn't fit the rating) always needs a
// person to look at that one draft, so Publish all never sends it. Plain code, no AI.
import { summaryContradictsRating } from "./rating-check.js";

export function draftWarning(draft) {
  const c = draft.content || {};
  const check = draft.ai_checks?.[0];
  if (check && !check.passed) return "the AI double-check didn't pass";
  if (draft.origin === "ai" && summaryContradictsRating(c.short, c.verdict, { claim: c.claim })) {
    return "the rating and summary don't match";
  }
  return null;
}

export function sortForPublishAll(drafts) {
  const ready = [];
  const skipped = [];
  for (const d of drafts || []) {
    const reviews = d.draft_reviews || [];
    const claim = d.content?.claim || "(no claim)";
    const warning = draftWarning(d);
    if (warning) skipped.push({ draft: d, claim, why: `warning: ${warning}` });
    else if (reviews.some((r) => r.decision === "request_changes")) skipped.push({ draft: d, claim, why: "sent back for changes" });
    else if (!reviews.some((r) => r.decision === "approve")) skipped.push({ draft: d, claim, why: "no approvals yet" });
    else ready.push(d);
  }
  return { ready, skipped };
}
