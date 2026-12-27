// Loads the claims: from the database first, then the last copy saved on this device,
// then the 21 claims built into the app. The app works offline and without Supabase.
import { TOPICS } from "../topics-data.js";
import { noDashes } from "./no-dashes.js";
import { supabase } from "./supabase.js";
import { rowToCorrection } from "./evidence-breakdown.js";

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
      .map((s) => ({ title: s.title, publisher: s.publisher, year: s.year, url: s.url, type: s.study_type, pmid: s.pmid, finding: s.finding || undefined })),
    corrections: (row.claim_corrections || []).map(rowToCorrection).sort((a, b) => String(b.changedOn).localeCompare(String(a.changedOn))),
  };
}

const CLAIM_COLUMNS = "id, claim, aliases, verdict, short, explanation, limitations, would_change, caution, reviewed_on, ai_assisted, checked_by, published_at";
const SOURCE_COLUMNS = "position, title, publisher, year, url, pmid, study_type";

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
    let { data, error } = await supabase
      .from("claims")
      .select(`${CLAIM_COLUMNS}, sources(${SOURCE_COLUMNS}, finding), claim_corrections(changed_on, old_verdict, new_verdict, note)`)
      .order("published_at", { ascending: true });
    // Before migration 0009 is run there's no "finding" column or corrections table:
    // ask again the old way, so the app keeps working either way.
    if (error) {
      ({ data, error } = await supabase
        .from("claims")
        .select(`${CLAIM_COLUMNS}, sources(${SOURCE_COLUMNS})`)
        .order("published_at", { ascending: true }));
    }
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
