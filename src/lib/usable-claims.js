import { EVIDENCE_LEVELS } from "../evidence-levels.js";

/** Keeps only claims the screens can show, so one damaged row or an old saved copy can't break the app. */
export function usableClaims(list) {
  if (!Array.isArray(list)) return [];
  const text = (v) => typeof v === "string" && v.trim() !== "";
  return list
    .filter((t) => t && text(t.id) && text(t.claim) && text(t.short) && text(t.explanation) && Object.hasOwn(EVIDENCE_LEVELS, t.verdict))
    .map((t) => ({ ...t, aliases: Array.isArray(t.aliases) ? t.aliases : [], sources: Array.isArray(t.sources) ? t.sources : [] }));
}
