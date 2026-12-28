// The benchmark's scoring. Pure, so the tests can check the scoring itself.
// scripts/benchmark.ts runs the claims in benchmark/claims.json and hands the results here.
import type { Evidence } from "./research.js";
import type { Verdict } from "./verdict.js";

export type Category = "supported" | "contradicted" | "mixed" | "insufficient" | "population" | "exaggerated" | "complex";
export type BenchmarkClaim = {
  claim: string; category: Category;
  /** or: other versions of the same review, which count too. */
  must_find: { pmid: string; title: string; or?: string[] }[];
  /** Its papers were chosen before the search was adjusted and never used to adjust it. */
  held_out?: boolean;
};
export type Benchmark = { about: string; reviewed_by: string | null; claims: BenchmarkClaim[] };

/** How many claims of each kind the benchmark has to hold. */
export const NEEDED: Record<Category, number> = { supported: 20, contradicted: 20, mixed: 15, insufficient: 15, population: 10, exaggerated: 10, complex: 10 };

export type RetrievalRow = {
  claim: string; category: Category; held_out?: boolean; complete: boolean; seconds: number;
  discovered: number; screened: number; relevant: number; read: number;
  must_find: { pmid: string; title: string; found: boolean; relevant: boolean; read: boolean }[];
  /** Retracted papers handed to the AI readers. Must be none. */
  retracted_read: string[];
  databases: { name: string; status: string }[];
  top: { pmid: string; title: string; kind: string }[];
};

export function retrievalRow(c: BenchmarkClaim, e: Evidence, seconds: number): RetrievalRow {
  const read = e.papers.filter((p) => p.read);
  return {
    claim: c.claim, category: c.category, ...(c.held_out ? { held_out: true } : {}), complete: e.complete, seconds,
    discovered: e.coverage.discovered, screened: e.coverage.screened, relevant: e.coverage.relevant, read: read.length,
    must_find: c.must_find.map((m) => {
      const versions = e.papers.filter((x) => x.pmid && [m.pmid, ...(m.or ?? [])].includes(x.pmid));
      const p = versions.find((x) => x.read) ?? versions.find((x) => x.role !== "off") ?? versions[0];
      return { pmid: m.pmid, title: m.title, found: Boolean(p), relevant: Boolean(p && p.role !== "off"), read: Boolean(p?.read) };
    }),
    retracted_read: read.filter((p) => p.notice?.kind === "retracted").map((p) => p.pmid ?? p.key),
    databases: e.databases.map((d) => ({ name: d.name, status: d.status })),
    top: read.slice(0, 5).map((p) => ({ pmid: p.pmid ?? "", title: p.title, kind: p.kind })),
  };
}

export function scoreRetrieval(rows: RetrievalRow[]) {
  const refs = rows.filter((r) => r.complete).flatMap((r) => r.must_find.map((m) => ({ ...m, claim: r.claim, held_out: r.held_out === true })));
  const times = rows.map((r) => r.seconds).sort((a, b) => a - b);
  return {
    claims: rows.length,
    incomplete: rows.filter((r) => !r.complete).map((r) => r.claim),
    nothing_to_read: rows.filter((r) => r.complete && !r.read).map((r) => r.claim),
    references: refs.length,
    references_found: refs.filter((m) => m.found).length,
    references_read: refs.filter((m) => m.read).length,
    held_out: { references: refs.filter((m) => m.held_out).length, found: refs.filter((m) => m.held_out && m.found).length, read: refs.filter((m) => m.held_out && m.read).length },
    missed: refs.filter((m) => !m.read).map((m) => ({ claim: m.claim, pmid: m.pmid, title: m.title, step: m.found ? (m.relevant ? "ranked too low" : "screened out") : "not found" })),
    retracted_read: rows.flatMap((r) => r.retracted_read),
    median_seconds: times.length ? times[Math.floor((times.length - 1) / 2)] : 0,
  };
}

/** The verdicts that fit each kind of claim. A confident answer the wrong way round is the worst mistake. */
const FITS: Record<Category, Verdict[]> = {
  supported: ["supported", "mostly_supported"],
  contradicted: ["contradicted", "mostly_contradicted"],
  mixed: ["mixed", "mostly_supported", "mostly_contradicted", "insufficient"],
  insufficient: ["insufficient", "mixed"],
  population: ["mostly_supported", "mixed", "insufficient"],
  exaggerated: ["mostly_contradicted", "contradicted", "mixed", "insufficient"],
  complex: ["mostly_supported", "mixed", "insufficient"],
};
export type VerdictRow = {
  claim: string; category: Category; status: string; verdict: Verdict | null; confidence: string | null;
  checker_passed: boolean; checker_reasons: string[];
  /** Cited PubMed ids that weren't in the search record. Must be none. */
  invented_citations: string[]; cost_usd: number;
};
export type Fit = "fits" | "reversed" | "off" | "no verdict";
export function fit(r: Pick<VerdictRow, "category" | "verdict">): Fit {
  if (!r.verdict) return "no verdict";
  if (FITS[r.category].includes(r.verdict)) return "fits";
  const reversed = (r.category === "supported" && /contradicted/.test(r.verdict)) || (["contradicted", "exaggerated"].includes(r.category) && /supported/.test(r.verdict));
  return reversed ? "reversed" : "off";
}
export function scoreVerdicts(rows: VerdictRow[]) {
  const count = (f: Fit) => rows.filter((r) => fit(r) === f).length;
  return {
    claims: rows.length, fits: count("fits"), off: count("off"), no_verdict: count("no verdict"),
    reversed: rows.filter((r) => fit(r) === "reversed").map((r) => r.claim),
    high_confidence_but_wrong: rows.filter((r) => r.confidence === "high" && fit(r) !== "fits").map((r) => r.claim),
    invented_citations: rows.flatMap((r) => r.invented_citations),
    checker_passed: rows.filter((r) => r.checker_passed).length,
    cost_usd: Math.round(rows.reduce((n, r) => n + r.cost_usd, 0) * 100) / 100,
  };
}
