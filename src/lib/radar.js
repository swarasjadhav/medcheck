// What the "What's new" page (/radar) shows, worked out from the published claims and their history. No AI and no made-up
// numbers: if nothing has changed, these return empty lists and the page says so.
import { EVIDENCE_LEVELS, LEVEL_ORDER } from "../evidence-levels.js";

const byDate = (a, b) => Date.parse(b) - Date.parse(a);

/** Claims with a publish or review date, newest first. */
export function newestClaims(topics) {
  return topics
    .map((topic) => ({ topic, at: topic.publishedAt || topic.reviewedOn }))
    .filter((x) => x.at && !Number.isNaN(Date.parse(x.at)))
    .sort((a, b) => byDate(a.at, b.at));
}

/** How many claims have each rating, strongest first. */
export function ratingCounts(topics) {
  return LEVEL_ORDER.map((level) => ({ level, label: EVIDENCE_LEVELS[level].label, count: topics.filter((t) => t.verdict === level).length }));
}

/** The most recent studies our ratings cite: at most one per claim, newest first. PubMed numbers go
 *  up over time, so they break ties within a year. */
export function newestStudies(topics, max = 6) {
  const all = topics
    .flatMap((topic) => (topic.sources || []).filter((s) => s.pmid && s.year && s.url).map((source) => ({ topic, source })))
    .sort((a, b) => b.source.year - a.source.year || Number(b.source.pmid) - Number(a.source.pmid));
  const claims = new Set();
  const studies = new Set();
  const out = [];
  for (const x of all) {
    if (claims.has(x.topic.id) || studies.has(x.source.pmid)) continue;
    claims.add(x.topic.id);
    studies.add(x.source.pmid);
    out.push(x);
    if (out.length === max) break;
  }
  return out;
}

/** History rows for claims we still show: { topic, at, from, to, changed }. `changed` is false when
 *  a claim was reviewed again and kept its rating. */
export function evidenceChanges(rows, topics) {
  const find = new Map(topics.map((t) => [t.id, t]));
  return (rows || [])
    .filter((r) => r.kind === "updated" && find.has(r.claim_id) && EVIDENCE_LEVELS[r.new_verdict])
    .map((r) => ({
      topic: find.get(r.claim_id),
      at: r.created_at,
      from: EVIDENCE_LEVELS[r.old_verdict] ? r.old_verdict : null,
      to: r.new_verdict,
      changed: Boolean(r.old_verdict) && r.old_verdict !== r.new_verdict,
    }))
    .sort((a, b) => byDate(a.at, b.at));
}

const NO_TABLE = new Set(["42P01", "PGRST205"]);

/** Rating changes from the database (supabase/migrations/0013). Until that has been run there is no
 *  history table, which is the same as having no changes. `client` is the Supabase client,
 *  or null when accounts aren't set up. Throws when the database can't be reached. */
export async function loadHistory(client) {
  if (!client) return [];
  const { data, error } = await client
    .from("claim_history")
    .select("claim_id, kind, old_verdict, new_verdict, created_at")
    .eq("kind", "updated")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    if (NO_TABLE.has(error.code)) return [];
    throw new Error("Couldn't load rating changes. Check your connection and try again.");
  }
  return data || [];
}

/** "Dec 14, 2026" in the person's own time zone. A plain date ("2026-12-14") stays that day everywhere. */
export function shortDate(value) {
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(String(value));
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(plain && { timeZone: "UTC" }) });
}
