// ClinicalTrials.gov (U.S. National Library of Medicine): the official register of clinical trials,
// through its free API v2, no key, no cost. https://clinicaltrials.gov/data-api/api
//
// Trials are shown to people as links only ("studies testing this"), never used for the rating:
// a registered trial says what is being tested, not what was found. Findings reach the rating
// through the published papers in PubMed.
const BASE = "https://clinicaltrials.gov/api/v2/studies";

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;
let fetcher: FetchLike = (url, init) => fetch(url, init);
/** Tests swap in a fake fetch so nothing reaches ClinicalTrials.gov. */
export function _setTrialsFetch(f: FetchLike) { fetcher = f; }

export type Trial = { nctId: string; title: string; status: string; hasResults: boolean; url: string; summary?: string };

const STATUS: Record<string, string> = {
  COMPLETED: "Completed", RECRUITING: "Recruiting", ACTIVE_NOT_RECRUITING: "Active, not recruiting",
  NOT_YET_RECRUITING: "Not yet recruiting", TERMINATED: "Stopped early", WITHDRAWN: "Withdrawn",
  SUSPENDED: "Suspended", ENROLLING_BY_INVITATION: "Enrolling by invitation", UNKNOWN: "Status unknown",
};

/** Parses a ClinicalTrials.gov API v2 answer. Pure. */
export function parseTrials(body: unknown): Trial[] {
  const studies = (body as { studies?: unknown[] })?.studies;
  if (!Array.isArray(studies)) return [];
  const out: Trial[] = [];
  for (const s of studies as Record<string, any>[]) {
    const id = s?.protocolSection?.identificationModule ?? {};
    const nctId = String(id.nctId ?? "");
    const title = String(id.briefTitle ?? "").replace(/\s+/g, " ").trim();
    if (!/^NCT\d{8}$/.test(nctId) || !title) continue;
    const raw = String(s?.protocolSection?.statusModule?.overallStatus ?? "UNKNOWN");
    const summary = String(s?.protocolSection?.descriptionModule?.briefSummary ?? "").replace(/\s+/g, " ").trim().slice(0, 1200);
    out.push({
      nctId, title, status: STATUS[raw] ?? "Status unknown", hasResults: s?.hasResults === true,
      url: `https://clinicaltrials.gov/study/${nctId}`, ...(summary ? { summary } : {}),
    });
  }
  return out;
}

/** Up to `max` registered trials for these words, ones with posted results first. Throws if the API fails. */
export async function searchTrials(words: string[], max = 3): Promise<Trial[]> {
  const term = words.map((w) => w.replace(/[^\p{L}\p{N} -]/gu, " ").trim()).filter(Boolean).join(" ");
  if (!term) return [];
  const u = new URL(BASE);
  u.searchParams.set("query.term", term);
  u.searchParams.set("pageSize", "10");
  u.searchParams.set("format", "json");
  const res = await fetcher(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`ClinicalTrials.gov answered ${res.status}`);
  const trials = parseTrials(await res.json());
  return [...trials.filter((t) => t.hasResults), ...trials.filter((t) => !t.hasResults)].slice(0, max);
}
