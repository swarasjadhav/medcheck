// The Totals tab on the Review screen. Totals for the whole app only, counted from rows the app already
// keeps: no names, emails or ids leave the server, and nothing new is recorded about anyone. Signed-in
// counts under 5 come back as null, because with so few accounts a number could point to a person.
import type { SupabaseClient } from "@supabase/supabase-js";

const FEW = 5;
const PAGE = 1000;

export type TeamTotals = {
  accounts: number; active7: number | null; active30: number | null;
  published: number; reviewed: number; under_review: number; with_pubmed: number;
  saved: number; requests: number; requests_open: number; reports: number; reports_open: number;
};

async function ids(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

export async function teamTotals(admin: SupabaseClient, now = Date.now()): Promise<TeamTotals> {
  const count = async (table: string, status?: string) => {
    let q = admin.from(table).select("*", { count: "exact", head: true });
    if (status) q = q.eq("status", status);
    const { count: n, error } = await q;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  const users = async () => {
    const out: { last_sign_in_at?: string | null }[] = [];
    for (let page = 1; ; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
      if (error) throw new Error(error.message);
      out.push(...data.users);
      if (data.users.length < PAGE) return out;
    }
  };
  const [people, claims, sources, saved, requests, requestsOpen, reports, reportsOpen] = await Promise.all([
    users(),
    ids((a, b) => admin.from("claims").select("id,checked_by").eq("status", "published").order("id").range(a, b)),
    ids((a, b) => admin.from("sources").select("id,claim_id").not("pmid", "is", null).order("id").range(a, b)),
    count("saved_claims"), count("claim_requests"), count("claim_requests", "new"), count("content_reports"), count("content_reports", "new"),
  ]);
  const signedIn = (days: number) => {
    const n = people.filter((u) => u.last_sign_in_at && now - Date.parse(u.last_sign_in_at) < days * 86_400_000).length;
    return n < FEW ? null : n;
  };
  const pubmed = new Set(sources.map((s) => s.claim_id));
  const reviewed = claims.filter((c) => c.checked_by === "team").length;
  return {
    accounts: people.length, active7: signedIn(7), active30: signedIn(30),
    published: claims.length, reviewed, under_review: claims.length - reviewed, with_pubmed: claims.filter((c) => pubmed.has(c.id)).length,
    saved, requests, requests_open: requestsOpen, reports, reports_open: reportsOpen,
  };
}
