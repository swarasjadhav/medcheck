// What the AI may still spend today: the daily cap, and never past the monthly one.
//
//   AI_DAILY_BUDGET_USD    the app's own cap for a day (people's searches and the team's tools). Default 0.5.
//   AI_MONTHLY_BUDGET_USD  the cap for everything in a calendar month (UTC), the nightly jobs and the idea
//                          list included. Default 20.
//
// At either cap new AI work stops. Searching, sources and saved answers don't use AI and carry on.
// These are our own estimates of the cost. Set a hard limit in the AI service's billing page as well.
import type { SupabaseClient } from "@supabase/supabase-js";
import { IDEA_LIST_RUN, NIGHTLY_RUN } from "./draftjob.js";
import { MONITOR_RUN } from "./monitor.js";
import { dailyBudgetUsd } from "./server.js";

const DEFAULT_MONTHLY = 20;
export function monthlyBudgetUsd(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.AI_MONTHLY_BUDGET_USD?.trim(), n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : DEFAULT_MONTHLY;
}

export type Spending = { today: number; month: number };
/** The daily figure to allow, so that today's spending also stays inside the month. Pure. */
export const allowedToday = (s: Spending, daily: number, monthly: number): number =>
  Math.max(0, Math.min(daily, s.today + Math.max(0, monthly - s.month)));

const PAGE = 1000;
/** What was spent this month and today, from the app's daily totals and the jobs' own records. Throws if it can't be read. */
export async function spending(admin: SupabaseClient, now = new Date()): Promise<Spending> {
  const day = now.toISOString().slice(0, 10), first = `${day.slice(0, 7)}-01`;
  const { data, error } = await admin.from("ai_spend_daily").select("day, est_cost_usd").gte("day", first);
  if (error) throw new Error(`Couldn't read the spending: ${error.message}`);
  const days = (data ?? []) as { day: string; est_cost_usd: number }[];
  const sum = (list: { est_cost_usd: number | null }[]) => list.reduce((n, r) => n + Number(r.est_cost_usd ?? 0), 0);
  // The jobs keep their costs in ai_checks. Other rows there are already in the daily totals.
  let jobs = 0;
  for (const run of [NIGHTLY_RUN, IDEA_LIST_RUN, MONITOR_RUN]) {
    for (let from = 0; ; from += PAGE) {
      const got = await admin.from("ai_checks").select("est_cost_usd").contains("checker", { started_by: run }).gte("created_at", `${first}T00:00:00Z`).order("id").range(from, from + PAGE - 1);
      if (got.error) throw new Error(`Couldn't read the jobs' spending: ${got.error.message}`);
      jobs += sum((got.data ?? []) as { est_cost_usd: number }[]);
      if ((got.data ?? []).length < PAGE) break;
    }
  }
  return { today: sum(days.filter((d) => d.day === day)), month: sum(days) + jobs };
}

/** The cap to pass to take_ai_quota. 0, so nothing is spent, when the records can't be read. */
export async function appBudgetUsd(admin: SupabaseClient): Promise<number> {
  try {
    return allowedToday(await spending(admin), dailyBudgetUsd(), monthlyBudgetUsd());
  } catch (e) {
    console.warn(`AI paused: ${(e as Error)?.message}`);
    return 0;
  }
}
/** What is left this month for a job that has its own cap. 0 when the records can't be read. */
export async function monthLeftUsd(admin: SupabaseClient): Promise<number> {
  try {
    return Math.max(0, monthlyBudgetUsd() - (await spending(admin)).month);
  } catch (e) {
    console.warn(`AI paused: ${(e as Error)?.message}`);
    return 0;
  }
}
