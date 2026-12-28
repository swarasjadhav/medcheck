import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { teamTotals } from "../api/_lib/team-totals.js";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

function db(tables: Record<string, any[]>, users: any[]) {
  return {
    auth: { admin: { listUsers: async () => ({ data: { users }, error: null }) } },
    from: (t: string) => ({
      select: (_: string, o?: { head?: boolean }) => {
        let rows = tables[t] ?? [];
        const q: any = {
          eq: (k: string, v: string) => ((rows = rows.filter((r) => r[k] === v)), q),
          not: (k: string) => ((rows = rows.filter((r) => r[k] != null)), q),
          order: () => q,
          range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
          then: (ok: any, no: any) => Promise.resolve(o?.head ? { count: rows.length, error: null } : { data: rows, error: null }).then(ok, no),
        };
        return q;
      },
    }),
  } as unknown as SupabaseClient;
}

test("totals count claims past 1,000 rows, and hide signed-in counts under 5", async () => {
  const claims = Array.from({ length: 1200 }, (_, i) => ({ id: `c${i}`, status: i < 1100 ? "published" : "paused", checked_by: i < 300 ? "team" : "ai_checker" }));
  const t = await teamTotals(db({
    claims, sources: [{ id: 1, claim_id: "c1", pmid: "1" }, { id: 2, claim_id: "c1", pmid: "2" }, { id: 3, claim_id: "c2", pmid: null }, { id: 4, claim_id: "c1150", pmid: "3" }],
    saved_claims: [{}, {}], claim_requests: [{ status: "new" }, { status: "done" }], content_reports: [],
  }, [...Array.from({ length: 5 }, () => ({ id: "secret", email: "a@b.c", last_sign_in_at: daysAgo(20) })), { last_sign_in_at: daysAgo(2) }, { last_sign_in_at: null }]), NOW);
  assert.deepEqual(t, { accounts: 7, active7: null, active30: 6, published: 1100, reviewed: 300, under_review: 800, with_pubmed: 1, saved: 2, requests: 2, requests_open: 1, reports: 0, reports_open: 0 });
});

test("the team check comes before any totals", () => {
  const src = readFileSync("api/team-tools.ts", "utf8");
  assert.ok(src.indexOf("isTeamMember(admin, user.id)") < src.indexOf("await teamTotals(admin)"));
});
