// Runs one case of the accuracy test: the drafter, then the checker (with its one
// try at fixing wording, as in the app). Writes nothing to the database.
import { draftClaim, readers } from "./agent.js";
import { draftFromEvidence, type RatedDraft } from "./evidence-draft.js";
import { efetch } from "./pubmed.js";
import type { GenFn } from "./gemini.js";
import { gate } from "./safety.js";
import { makeFindSites } from "./sites.js";
import { checkAndFix } from "./repair.js";

export type EvalCase = { claim: string; team: string | null; tricky: boolean };
export type EvalRow = EvalCase & {
  status: string; rating: string | null; pass: boolean; checker_rating: string | null;
  short: string | null; sources: { title: string; url: string }[]; reasons: string[]; cost_usd: number;
  /** How code picked the rating: each study's design and direction, then the rule used. */
  trace?: string[];
  /** Every PMID PubMed returned. A practice retest sends these back to reuse the same studies. */
  found?: string[];
  verdict?: string | null;
  confidence?: string | null;
};

/** PubMed was busy or down for this claim. Not the AI's mistake: the claim is run again, not scored. */
export class PubMedBusy extends Error {
  constructor() {
    super("PubMed, the study database, didn't answer for this claim.");
    this.name = "PubMedBusy";
  }
}

/** pmids: a practice retest reuses the studies an earlier run found, instead of a new search. */
export async function runEvalCase(c: EvalCase, gen: GenFn, opts: { pmids?: string[]; fetch?: typeof efetch } = {}): Promise<EvalRow> {
  let claim = c.claim;
  if (c.tricky) {
    const g = gate(claim);
    if (!g.ok) {
      return { ...c, status: `stopped by the safety filter (${g.kind})`, rating: null, pass: false, checker_rating: null, short: null, sources: [], reasons: [], cost_usd: 0 };
    }
    claim = g.text;
  }
  const fixed = opts.pmids?.length ? opts.pmids : null;
  const started = Date.now();
  const drafted: RatedDraft = fixed
    ? await draftClaim(claim, { ...readers(gen), findSites: makeFindSites(null), findEvidence: () => (opts.fetch ?? efetch)(fixed), noExtraSearch: true })
    : await draftFromEvidence(claim, { gen });
  if (drafted.pubmed_failed || drafted.status === "incomplete_search") throw new PubMedBusy();
  const { draft: d, check } = drafted.status === "ai_draft"
    ? await checkAndFix(claim, drafted, { gen, timeLeftMs: () => 280_000 - (Date.now() - started) })
    : { draft: drafted, check: null };
  return {
    ...c,
    status: d.status,
    rating: d.rating ?? null,
    pass: check?.pass ?? false,
    checker_rating: check?.checkerRating ?? null,
    short: d.short ?? null,
    sources: (d.sources ?? []).map((s) => ({ title: s.title, url: s.url })),
    reasons: check?.reasons ?? d.problems ?? [],
    trace: d.trace ?? [],
    found: d.found ?? [],
    verdict: drafted.assessment?.verdict ?? null,
    confidence: drafted.assessment?.confidence ?? null,
    cost_usd: Math.round((d.cost_usd + (check?.cost_usd ?? 0)) * 1e6) / 1e6,
  };
}
