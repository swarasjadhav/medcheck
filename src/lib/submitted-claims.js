// Review > From users: turning a claim someone added into a published one. The team writes the answer
// and picks the rating; the database checks the approval itself (publish_draft).
import { checkLink } from "./add-claim.js";
import { isTrustedLink } from "./trusted-sites.js";

/** True for a draft that came from "Add a claim" (api/submit-claim.ts). */
export const isSubmission = (draft) => draft?.origin === "request" && Boolean(draft.content?.submission);

/** The draft's content with the team's edits. Pure. */
export function editedContent(content, edits) {
  return {
    ...content,
    ...Object.fromEntries(["claim", "verdict", "short", "explanation", "limitations", "would_change"].map((f) => [f, String(edits[f] ?? "").trim()])),
    caution: String(edits.caution ?? "").trim() || null,
    sources: edits.sources.map((s) => {
      const url = String(s.url ?? "").trim();
      const link = checkLink(url);
      return { ...s, title: String(s.title ?? "").trim(), publisher: s.pmid || !link.ok ? s.publisher : link.name, url };
    }),
    // Set once a team member has picked the rating, so the next one doesn't mistake the sender's for it.
    submission: { ...content.submission, team_rated: Boolean(edits.verdict) },
  };
}

/** What still has to be filled in before it can be approved. Pure. @returns {string[]} */
export function missingParts(c) {
  const out = [];
  if (String(c.claim || "").length < 5 || String(c.claim).length > 200) out.push("the claim, in 5 to 200 characters");
  if (!c.submission?.team_rated || !c.verdict) out.push("your rating");
  if (!c.short) out.push("the one-line summary");
  if (!c.explanation) out.push("what the evidence says");
  if (!c.limitations) out.push("the limitations");
  if (!c.would_change) out.push("what would change this conclusion");
  if (!c.sources?.length) out.push("at least one source");
  else if (c.sources.some((s) => String(s.title || "").length < 3 || !isTrustedLink(s.url))) out.push("a title and a trusted link for every source");
  return out;
}

const ok = ({ data, error }) => { if (error) throw error; return data; };

/** Saves the team's edits. Only a real change is saved, because the database clears earlier approvals. */
export async function saveSubmission(db, draft, content) {
  if (JSON.stringify(content) === JSON.stringify(draft.content)) return;
  const rows = ok(await db.from("claim_drafts").update({ content }).eq("id", draft.id).eq("status", "in_review").select("id"));
  if (!rows?.length) throw new Error("Someone else already handled this claim. Refresh the page.");
}

/** Saves, approves and publishes. With a two-person check on, it waits for the second approval. */
export async function approveSubmission(db, draft, content) {
  const missing = missingParts(content);
  if (missing.length) throw new Error(`Still needed: ${missing.join(", ")}.`);
  await saveSubmission(db, draft, content);
  const mine = { draft_id: draft.id, decision: "approve", note: null };
  const { error } = await db.from("draft_reviews").insert(mine);
  // Already reviewed by this person: change that review instead.
  if (error?.code === "23505") ok(await db.from("draft_reviews").update({ decision: "approve", note: null }).eq("draft_id", draft.id).eq("reviewer_id", (await db.auth.getUser()).data.user.id));
  else if (error) throw error;
  const { error: held } = await db.rpc("publish_draft", { p_draft: draft.id });
  if (held) return { published: false, message: `Your approval is saved, but it isn't published yet: ${held.message}.` };
  return { published: true, message: "Approved. It's in the app now." };
}

/**
 * Everyone who added a claim, with their approved claims together, for volunteer hours. Grouped by
 * account, so two people with the same name stay apart. Dates are the days claims were sent. Pure.
 * @param {any[]} drafts @param {{ from?: string, to?: string }} [dates] YYYY-MM-DD, both included
 */
export function peopleFrom(drafts, { from = "", to = "" } = {}) {
  const people = new Map();
  for (const d of drafts || []) {
    // A deleted account's claims have no name and no account, so there is nobody to credit.
    if (!isSubmission(d) || !d.created_by) continue;
    const at = new Date(d.created_at);
    if ((from && at < new Date(`${from}T00:00:00`)) || (to && at > new Date(`${to}T23:59:59.999`))) continue;
    const s = d.content.submission;
    const p = people.get(d.created_by) ?? { id: d.created_by, name: "", school: "", sent: 0, waiting: 0, approved: [] };
    // Drafts come oldest first, so the latest name and school they gave are used.
    p.name = s.name || p.name;
    p.school = s.school || p.school;
    p.sent++;
    if (d.status === "in_review") p.waiting++;
    if (d.status === "published") p.approved.push({ id: d.id, claimId: d.claim_id, claim: d.content.claim, sentAt: d.created_at });
    people.set(d.created_by, p);
  }
  return [...people.values()].sort((a, b) => b.approved.length - a.approved.length || a.name.localeCompare(b.name));
}

/** Hours for a number of approved claims, to two decimals. */
export const hoursFor = (approved, minutesEach) => Math.round((approved * minutesEach * 100) / 60) / 100;
