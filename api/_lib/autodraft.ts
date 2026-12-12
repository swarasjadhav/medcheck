// The weekly AI drafting job (api/cron-draft.ts). Pure logic here so tests can drive it.
//
// Each run drafts a small batch of new claims. A draft that passes the second AI's check is
// published as "Summarized by AI" (only when the database switch and accuracy test allow it);
// the rest are held as drafts and not shown. Medicine and dose claims are never published.
//
// Where topics come from, in order:
//   1. Questions people asked that MedCheck had no claim for (claim_requests, oldest first).
//   2. Popular beliefs listed on the trusted sites' myth-and-fact pages (api/_lib/popular.ts).
//   3. The idea list in data/claim-ideas.txt, top to bottom.
// Claims MedCheck already has, as a claim or a draft, are skipped before any money is spent.
//
// Limits: AI_CRON_ENABLED must be "true" (off by default) and the accuracy test recorded, at most one run a week, at most
// AI_CRON_BATCH claims (default 3), it stops before AI_CRON_WEEKLY_BUDGET_USD (default $0.25) is
// spent, and every claim also counts against the app's daily AI budget.
import { gate } from "./safety.js";
import { isKnown, remember, type Known } from "./dedupe.js";

export type AutoDraftDeps = {
  alreadyRanThisWeek: () => Promise<boolean>;
  requests: () => Promise<string[]>;
  /** Popular claims from the trusted sites' myth pages, with what finding them cost. */
  popular?: () => Promise<{ claims: string[]; cost_usd: number }>;
  ideas: () => Promise<string[]>;
  known: () => Promise<Known>;
  /** The app's daily AI budget. False once today's budget is used up. */
  takeQuota: () => Promise<boolean>;
  /** Drafts, checks and saves one claim (published only if it passes). Returns what it cost and what happened. */
  draft: (claim: string) => Promise<{ cost_usd: number; outcome: string }>;
  weeklyBudgetUsd: number;
  batch: number;
  /** Milliseconds left before the server stops the run; no new claim starts after this. */
  timeLeftMs: () => number;
};

export type AutoDraftResult = { ran: boolean; reason?: string; tried: { claim: string; outcome: string }[]; spent_usd: number };

// The most one claim has cost in testing is an estimate; leave room for it before starting another.
export const ROOM_PER_CLAIM_USD = 0.05;
export const ROOM_PER_CLAIM_MS = 90_000;

export function envSettings(env: Record<string, string | undefined>) {
  const num = (v: string | undefined, d: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : d;
  };
  return {
    enabled: (env.AI_CRON_ENABLED ?? "").trim().toLowerCase() === "true",
    weeklyBudgetUsd: num(env.AI_CRON_WEEKLY_BUDGET_USD, 0.25, 20),
    batch: Math.floor(num(env.AI_CRON_BATCH, 3, 10)),
  };
}

/** Picks the next topics: requests first, then popular claims, then ideas. Skips unsafe, empty and known claims. */
export function pickTopics(requests: string[], ideas: string[], known: Known, max: number, popular: string[] = []): string[] {
  const out: string[] = [];
  const seen: Known = { texts: new Set(known.texts), slugs: new Set(known.slugs) };
  for (const raw of [...requests, ...popular, ...ideas]) {
    if (out.length >= max) break;
    const g = gate(raw);
    if (!g.ok || isKnown(seen, g.text)) continue;
    remember(seen, g.text);
    out.push(g.text);
  }
  return out;
}

export async function runAutoDraft(deps: AutoDraftDeps): Promise<AutoDraftResult> {
  const result: AutoDraftResult = { ran: false, tried: [], spent_usd: 0 };
  if (deps.batch <= 0 || deps.weeklyBudgetUsd <= 0) return { ...result, reason: "The batch size or weekly budget is 0." };
  if (await deps.alreadyRanThisWeek()) return { ...result, reason: "Already ran this week." };
  const [requests, ideas, known] = await Promise.all([deps.requests(), deps.ideas(), deps.known()]);
  // Only look for popular claims when people's questions don't fill the batch.
  let popular: string[] = [];
  if (deps.popular && pickTopics(requests, [], known, deps.batch).length < deps.batch) {
    const found = await deps.popular().catch(() => ({ claims: [] as string[], cost_usd: 0 }));
    popular = found.claims;
    result.spent_usd = found.cost_usd;
  }
  const topics = pickTopics(requests, ideas, known, deps.batch, popular);
  if (!topics.length) return { ...result, reason: "No new topics: every request and idea is already a claim or draft." };
  result.ran = true;
  for (const claim of topics) {
    if (result.spent_usd + ROOM_PER_CLAIM_USD > deps.weeklyBudgetUsd) { result.reason = "Stopped at the weekly budget."; break; }
    if (deps.timeLeftMs() < ROOM_PER_CLAIM_MS) { result.reason = "Stopped before the time limit."; break; }
    if (!(await deps.takeQuota())) { result.reason = "Today's AI budget is used up."; break; }
    try {
      const r = await deps.draft(claim);
      result.spent_usd = Math.round((result.spent_usd + r.cost_usd) * 1e6) / 1e6;
      result.tried.push({ claim, outcome: r.outcome });
    } catch (e) {
      result.tried.push({ claim, outcome: `error: ${e instanceof Error ? e.message : "unknown"}` });
    }
  }
  return result;
}
