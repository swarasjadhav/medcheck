// Loads the claims: from the database first, then the last copy saved on this device,
// then the 20 claims built into the app. The app works offline and without Supabase.
import { TOPICS } from "../topics-data.js";
import { supabase } from "./supabase.js";

const CACHE_KEY = "medcheck.claims.v1";

// Database rows use snake_case; the screens use the same shape as topics-data.js.
export function rowToTopic(row) {
  return {
    id: row.id,
    claim: row.claim,
    aliases: row.aliases || [],
    verdict: row.verdict,
    short: row.short,
    explanation: row.explanation,
    limitations: row.limitations,
    wouldChange: row.would_change,
    caution: row.caution || undefined,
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
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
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
    if (!data || data.length === 0) return { topics: cachedClaims(), from: "device" };
    const topics = data.map(rowToTopic);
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
