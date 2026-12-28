// Shared by the tests for approving and adding many claims.
/** A small in-memory stand-in for the parts of Supabase the bulk code uses. */
export function fakeDb(claims: any[], { approvals = 1, drafts = [] as any[], failSources = "" } = {}) {
  const tables: Record<string, any[]> = {
    claims: claims.map(({ sources: _s, ...c }) => ({ ...c })), claim_drafts: drafts, review_settings: [{ required_approvals: approvals }],
    sources: claims.flatMap((c) => (c.sources ?? []).map((s: any) => ({ ...s, claim_id: c.id }))),
  };
  let fails = failSources ? 1 : 0;
  const from = (name: string) => {
    const tests: ((r: any) => boolean)[] = [];
    let op = "select", value: any;
    const run = () => {
      const hit = tables[name].filter((r) => tests.every((t) => t(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, value));
      if (op === "delete") tables[name] = tables[name].filter((r) => !hit.includes(r));
      if (op === "insert") {
        if (name === "sources" && fails && [value].flat()[0].claim_id === failSources) { fails--; return { data: null, error: new Error("network") }; }
        if (name === "claims" && value.some((v: any) => tables.claims.some((c) => c.id === v.id))) return { data: null, error: new Error("duplicate key") };
        tables[name].push(...[value].flat().map((v: any) => ({ ...v })));
      }
      return { data: hit.map((r) => (name === "claims" ? { ...r, sources: tables.sources.filter((s) => s.claim_id === r.id) } : r)) as any[], error: null };
    };
    const q: any = {
      select: () => q, limit: () => q,
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      update: (v: any) => { op = "update"; value = v; return q; }, delete: () => { op = "delete"; return q; }, insert: (v: any) => { op = "insert"; value = v; return q; },
      maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
      then: (done: any) => done(run()),
    };
    return q;
  };
  const get = (id: string) => ({ ...tables.claims.find((c) => c.id === id), sources: tables.sources.filter((s) => s.claim_id === id) });
  return { from, get, tables } as any;
}
