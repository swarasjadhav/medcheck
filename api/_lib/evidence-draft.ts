// Research, then draft, from one evidence record. Every way a claim gets rated comes through here:
// a person's search, a submission, the team's tools, the nightly job, the accuracy test and scripts.
import { draftClaim, makeAsk, readers, type Draft } from "./agent.js";
import { getEvidence, IncompleteSearch, incompleteMessage, publicEvidence, type EvidenceDeps, type PublicEvidence } from "./evidence.js";
import { makeGen, type GenFn } from "./gemini.js";
import type { Evidence } from "./research.js";
import { makeFindSites, type SiteSearchFn } from "./sites.js";
import { assess, gapsIn, type Assessment } from "./verdict.js";

export type RatedDraft = Draft & { assessment?: Assessment; research?: PublicEvidence };

/** Adds the verdict, the confidence and the public search record to a finished draft. Pure. */
export function withAssessment(claim: string, d: Draft, e: Evidence): RatedDraft {
  if (d.status !== "ai_draft" || !d.rating || !d.readers) return { ...d, research: publicEvidence(e) };
  const assessment = assess({
    rating: d.rating, first: d.readers.first, second: d.readers.second, claim, gaps: gapsIn(e),
    registered: new Map(e.records.flatMap((r) => (r.registered ? [[r.pmid, r.registered] as const] : []))),
    references: new Map(e.records.flatMap((r) => (r.references ? [[r.pmid, r.references] as const] : []))),
  });
  return { ...d, assessment, research: publicEvidence(e, assessment) };
}

export async function draftFromEvidence(claim: string, opts: EvidenceDeps & { gen?: GenFn; findSites?: SiteSearchFn; skipThin?: boolean } = {}): Promise<RatedDraft> {
  const gen = opts.gen ?? makeGen();
  let e: Evidence | null = null, spent = 0;
  const drafted = await draftClaim(claim, {
    ...readers(gen), codeSearchOnly: true, skipThin: opts.skipThin,
    findSites: opts.findSites ?? makeFindSites(null),
    // Called after the claim has been sorted, so a personal question is never searched.
    findDirect: async (c) => {
      e = await getEvidence(c, { ...opts, ask: opts.ask === undefined ? makeAsk(gen) : opts.ask, addSpend: async (usd) => { spent += usd; } });
      if (!e.complete) throw new IncompleteSearch(e);
      return e.records;
    },
  });
  const d = { ...drafted, cost_usd: Math.round((drafted.cost_usd + spent) * 1e6) / 1e6 };
  const evidence = e as Evidence | null;
  if (!evidence) return d;
  if (d.status === "incomplete_search") return { ...d, problems: [incompleteMessage(evidence)], research: publicEvidence(evidence) };
  return withAssessment(claim, d, evidence);
}
