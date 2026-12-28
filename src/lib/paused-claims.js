// The "Paused claims" list in Review: which paused claims need the closest look, and how one goes back
// into the app. Plain code, no AI. The database still checks the approval (publish_draft).
import { orderedSources } from "./source-edit.js";
import { saysUnclear, SAYS_UNCLEAR, summaryContradictsRating } from "./rating-check.js";

const NOT = /\b(not|no|never|none|cannot|can't|isn't|aren't|doesn't|don't|didn't|won't|without|little|rarely|unlikely|harmful|negative|contradicts?|myth|false|unsupported)\b/i;

/**
 * Why a claim's rating may not fit its own one-line summary, or null. Wider than the check drafts go
 * through, because here a false alarm only costs a second look. Made for the plain, repetitive way the
 * AI wrote its summaries: it would flag many claims a person wrote. It can't tell if a rating is right.
 * @param {{ claim?: string, short?: string, verdict?: string }} c @returns {string | null}
 */
export function ratingConcern(c) {
  const short = String(c.short || ""), claim = String(c.claim || "");
  if (c.verdict === "unclear" && !saysUnclear(short)) return "The summary seems to give an answer, but the rating is Unclear.";
  if (c.verdict === "limited" && (SAYS_UNCLEAR.test(short) || NOT.test(short))) return "The summary sounds mixed or goes against the claim, but the rating is Limited (some support).";
  // "Children do not get depressed" is proven wrong by a summary with no "not" in it, so those are skipped.
  if (c.verdict === "contradicts" && !NOT.test(short) && !NOT.test(claim)) return "The summary doesn't say the claim is wrong, but the rating is Contradicts.";
  return summaryContradictsRating(short, c.verdict || "", { claim });
}

/** Claims sorted into the three piles the screen shows. Every claim is in exactly one.
 * @param {any[]} claims @returns {Record<"mismatch" | "unclear" | "other", any[]>} */
export function sortPaused(claims) {
  const piles = { mismatch: [], unclear: [], other: [] };
  for (const c of claims || []) piles[ratingConcern(c) ? "mismatch" : c.verdict === "unclear" ? "unclear" : "other"].push(c);
  return piles;
}

/** A claim row and its sources, with any edits, in the shape a draft uses (see _copy_draft_to_claims). */
export function draftContent(row, edits = {}) {
  return {
    claim: row.claim, aliases: row.aliases || [], verdict: row.verdict, short: row.short, explanation: row.explanation,
    limitations: row.limitations, would_change: row.would_change, caution: row.caution || "",
    sources: orderedSources(row.sources),
    ...edits,
  };
}

/**
 * Puts a paused claim back: a draft, this person's approval, then publish_draft, which counts the
 * approvals itself. The claim then shows as checked by the team.
 * @returns {Promise<{ published: boolean, message: string }>}
 */
export async function putBack(db, row, edits, note) {
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const now = ok(await db.from("claims").select("status").eq("id", row.id).maybeSingle());
  if (now?.status !== "paused") throw new Error("Someone else already handled this claim. Refresh the list.");
  const open = ok(await db.from("claim_drafts").select("id").eq("claim_id", row.id).in("status", ["editing", "in_review"]).limit(1));
  if (open.length) return { published: false, message: "This claim already has a draft waiting. Finish it under Drafts." };
  return publishAsTeam(db, row.id, draftContent(row, edits), note, "Approved. It's back in the app.");
}

/** Saves a claim as a draft, adds this person's approval and publishes it. The database counts the approvals.
 * @returns {Promise<{ published: boolean, message: string }>} */
export async function publishAsTeam(db, claimId, content, note, message) {
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const draft = ok(await db.from("claim_drafts").insert({ claim_id: claimId, content, origin: "ai", status: "in_review" }).select("id").single());
  try {
    ok(await db.from("draft_reviews").insert({ draft_id: draft.id, decision: "approve", note: note || null }));
    ok(await db.rpc("publish_draft", { p_draft: draft.id }));
  } catch (e) {
    return { published: false, message: `Not published yet: ${e.message}. It's waiting under Drafts.` };
  }
  return { published: true, message };
}
