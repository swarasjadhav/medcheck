// Loads the claims: from the database first, then the last copy saved on this device,
// then the 21 claims built into the app. The app works offline and without Supabase.
import { TOPICS } from "../topics-data.js";
import { noDashes } from "./no-dashes.js";
import { supabase } from "./supabase.js";
import { usableClaims } from "./usable-claims.js";

const CACHE_KEY = "medcheck.claims.v1";

// Database rows use snake_case; the screens use the same shape as topics-data.js.
// Written text loses any em dash (the team's style), even in claims saved before that rule.
export function rowToTopic(row) {
  return {
    id: row.id,
    claim: noDashes(row.claim),
    aliases: row.aliases || [],
    verdict: row.verdict,
    short: noDashes(row.short),
    explanation: noDashes(row.explanation),
    limitations: noDashes(row.limitations),
    wouldChange: noDashes(row.would_change),
    caution: noDashes(row.caution) || undefined,
    reviewedOn: row.reviewed_on || undefined,
    aiAssisted: Boolean(row.ai_assisted),
    checkedBy: row.checked_by || "team",
    sources: (row.sources || [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ title: s.title, publisher: s.publisher, year: s.year, url: s.url, type: s.study_type, pmid: s.pmid })),
  };
}

export function cachedClaims() {
  try {
    const saved = usableClaims(JSON.parse(localStorage.getItem(CACHE_KEY) || "null"));
    if (saved.length) return saved;
  } catch {
    // ignore a broken cache
  }
  return TOPICS;
}

export async function loadClaims() {
  if (!supabase) return { topics: TOPICS, from: "built-in" };
  try {
    const { data, error } = await supabase
      .from("claims")
      .select("id, claim, aliases, verdict, short, explanation, limitations, would_change, caution, reviewed_on, ai_assisted, checked_by, published_at, sources(position, title, publisher, year, url, pmid, study_type)")
      .order("published_at", { ascending: true });
    if (error) throw error;
    const topics = usableClaims((data || []).map(rowToTopic));
    // No claims at all means they were taken down, so an old saved copy must not bring them back.
    if (!topics.length) return { topics: TOPICS, from: "built-in" };
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(topics));
    } catch {
      // storage full or blocked: fine, we just won't have an offline copy
    }
    return { topics, from: "live" };
  } catch {
    return { topics: cachedClaims(), from: "device" };
  }
}
