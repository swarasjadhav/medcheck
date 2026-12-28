// The spending caps, and one answer for people who ask the same thing at the same moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedToday, appBudgetUsd, monthLeftUsd, monthlyBudgetUsd, spending } from "../api/_lib/budget.js";
import { oneAtATime, shared } from "../api/_lib/once.js";

test("the day's allowance never goes past what is left of the month", () => {
  assert.equal(allowedToday({ today: 0.1, month: 5 }, 0.5, 20), 0.5);
  assert.equal(Math.round(allowedToday({ today: 0.1, month: 19.9 }, 0.5, 20) * 100) / 100, 0.2);
  assert.equal(allowedToday({ today: 0.3, month: 25 }, 0.5, 20), 0.3, "nothing more than was already spent");
  assert.equal(monthlyBudgetUsd({} as NodeJS.ProcessEnv), 20);
  assert.equal(monthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "0" } as unknown as NodeJS.ProcessEnv), 0);
  assert.equal(monthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "lots" } as unknown as NodeJS.ProcessEnv), 20);
});

type Row = Record<string, unknown>;
/** A database that answers each table with fixed rows, or an error. */
const db = (tables: Record<string, Row[] | Error>) => ({
  from: (table: string) => {
    const rows = tables[table];
    let run = "";
    const q: Record<string, unknown> = {};
    for (const m of ["select", "gte", "order", "limit"]) q[m] = () => q;
    q.contains = (_c: string, v: { started_by: string }) => { run = v.started_by; return q; };
    const answer = () => (rows instanceof Error ? { data: null, error: { message: rows.message } } : { data: rows.filter((r) => !run || r.run === run), error: null });
    q.range = async () => answer();
    q.then = (ok: (v: unknown) => void) => ok(answer());
    return q;
  },
}) as never;

test("the month counts the app and the nightly jobs, and nothing twice", async () => {
  const s = await spending(db({
    ai_spend_daily: [{ day: "2026-12-01", est_cost_usd: 2 }, { day: "2026-12-28", est_cost_usd: 0.4 }],
    ai_checks: [{ run: "nightly new claims", est_cost_usd: 3 }, { run: "idea list", est_cost_usd: 1 }, { run: "a person's AI search", est_cost_usd: 9 }],
  }), new Date("2026-12-28T05:00:00Z"));
  assert.equal(s.today, 0.4);
  assert.equal(Math.round(s.month * 100) / 100, 6.4);
});

test("when the spending can't be read, nothing is spent", async () => {
  const broken = db({ ai_spend_daily: new Error("down"), ai_checks: [] });
  assert.equal(await appBudgetUsd(broken), 0);
  assert.equal(await monthLeftUsd(broken), 0);
});

test("the same question at the same moment is worked on once", async () => {
  let n = 0;
  const work = async () => { n++; await new Promise((r) => setTimeout(r, 5)); return n; };
  assert.deepEqual(await Promise.all([shared("k", work), shared("k", work), shared("other", work)]), [2, 2, 2]);
  assert.equal(n, 2);
  await assert.rejects(shared("bad", async () => { throw new Error("x"); }));
  assert.equal(await shared("bad", async () => 7), 7, "a failure isn't kept");
});

/** The ai_work table: one row per key. */
function workTable(rows = new Map<string, string>(), missing = false) {
  const admin = { from: () => ({
    insert: async (r: { key: string; started_at: string }) => {
      if (missing) return { error: { code: "PGRST205" } };
      if (rows.has(r.key)) return { error: { code: "23505" } };
      rows.set(r.key, r.started_at);
      return { error: null };
    },
    update: (v: { started_at: string }) => ({ eq: (_: string, key: string) => ({ lt: (_c: string, cutoff: string) => ({ select: async () => {
      if (!(rows.get(key)! < cutoff)) return { data: [] };
      rows.set(key, v.started_at);
      return { data: [{ key }] };
    } }) }) }),
    delete: () => ({ eq: (_: string, key: string) => ({ eq: async (_c: string, at: string) => { if (rows.get(key) === at) rows.delete(key); return {}; } }) }),
  }) };
  return { admin: admin as never, rows };
}
const sleep = () => new Promise<void>((r) => setTimeout(r, 1));

test("across servers the second person waits, then finds the first one's answer", async () => {
  const { admin, rows } = workTable();
  let paid = 0, saved: string | null = null;
  const work = async () => { if (saved) return saved; paid++; await new Promise((r) => setTimeout(r, 10)); return (saved = "answer"); };
  assert.deepEqual(await Promise.all([oneAtATime(admin, "q", work, { sleep }), oneAtATime(admin, "q", work, { sleep })]), ["answer", "answer"]);
  assert.equal(paid, 1);
  assert.equal(rows.size, 0);
});

test("work that was cut off doesn't block the next person, and neither does a missing table or an error", async () => {
  const old = workTable(new Map([["q", "2020-01-01T00:00:00.000Z"]]));
  assert.equal(await oneAtATime(old.admin, "q", async () => 1, { sleep }), 1);
  assert.equal(await oneAtATime(workTable(undefined, true).admin, "q", async () => 2, { sleep }), 2);
  const t = workTable();
  await assert.rejects(oneAtATime(t.admin, "q", async () => { throw new Error("x"); }, { sleep }));
  assert.equal(t.rows.size, 0);
});
