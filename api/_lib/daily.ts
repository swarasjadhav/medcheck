// The claim of the day, for the home screen widget. Plain logic so tests can drive it.
import { noDashes } from "./text.js";

export type DailyClaim = { id: string; claim: string; verdict: string; short: string; checked_by?: string | null };

const LABELS: Record<string, string> = {
  strong: "Strong evidence",
  limited: "Limited evidence",
  unclear: "Unclear / mixed",
  contradicts: "Contradicts claim",
};

/** The same claim all day for everyone, a different one each day (UTC), cycling through the list. */
export function pickClaimOfDay<T extends { id: string }>(claims: T[], now: Date): T | null {
  if (!claims.length) return null;
  const sorted = [...claims].sort((a, b) => a.id.localeCompare(b.id));
  const day = Math.floor(now.getTime() / 86_400_000);
  return sorted[day % sorted.length];
}

/** What the widget shows. Short enough for the smallest widget; the app has the rest. */
export function widgetView(c: DailyClaim, siteUrl: string, now: Date) {
  return {
    date: now.toISOString().slice(0, 10),
    id: c.id,
    claim: noDashes(c.claim),
    verdict: c.verdict,
    label: LABELS[c.verdict] ?? c.verdict,
    short: noDashes(c.short),
    ai: c.checked_by === "ai_checker" ? "Summarized by AI" : null,
    url: `${siteUrl.replace(/\/+$/, "")}/claim/${c.id}`,
    app_url: `medcheck://claim/${c.id}`,
  };
}
