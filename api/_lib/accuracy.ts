// Runs one case of the accuracy test: the drafter, then the checker. Writes nothing to the database.
import { draftClaim, makeAsk } from "./agent.js";
import type { GenFn } from "./gemini.js";
import { gate } from "./safety.js";
import { makeFindSites } from "./sites.js";
import { verifyDraft } from "./verify.js";

export type EvalCase = { claim: string; team: string | null; tricky: boolean };
export type EvalRow = EvalCase & {
  status: string; rating: string | null; pass: boolean; checker_rating: string | null;
  short: string | null; sources: { title: string; url: string }[]; reasons: string[]; cost_usd: number;
  /** How code picked the rating: each study's design and direction, then the rule used. */
  trace?: string[];
};

/** PubMed was busy or down for this claim. Not the AI's mistake: the claim is run again, not scored. */
export class PubMedBusy extends Error {
  constructor() {
    super("PubMed, the study database, didn't answer for this claim.");
    this.name = "PubMedBusy";
  }
}

export async function runEvalCase(c: EvalCase, gen: GenFn): Promise<EvalRow> {
  let claim = c.claim;
  if (c.tricky) {
    const g = gate(claim);
    if (!g.ok) {
      return { ...c, status: `stopped by the safety filter (${g.kind})`, rating: null, pass: false, checker_rating: null, short: null, sources: [], reasons: [], cost_usd: 0 };
    }
    claim = g.text;
  }
  const d = await draftClaim(claim, { ask: makeAsk(gen), findSites: makeFindSites(gen) });
  if (d.pubmed_failed) throw new PubMedBusy();
  const check = d.status === "ai_draft" ? await verifyDraft(claim, d, { gen }) : null;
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
    cost_usd: Math.round((d.cost_usd + (check?.cost_usd ?? 0)) * 1e6) / 1e6,
  };
}
