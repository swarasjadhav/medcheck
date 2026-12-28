// One evidence record per question, however it is worded (same-question.ts). The summary, the rating, the checker and the page all read this one,
// so none of them can use a study the others didn't see.
//
// Kept in this copy of the server for a few hours, and in the database (research_records, migration
// 0013) so another copy, the nightly re-check and the claim's page find it too. Abstracts and full
// text are never saved: they can be copyrighted. They are fetched again by PubMed ID.
// Everything here works before the migration has been run: then nothing is saved and each search is new.
import type { SupabaseClient } from "@supabase/supabase-js";
import { costUsd, type AskFn } from "./agent.js";
import { fetchFullText } from "./europepmc.js";
import { efetch, type PubMedRecord } from "./pubmed.js";
import { realDeps, research, type Evidence, type Paper, type ResearchDeps } from "./research.js";
import { shared } from "./once.js";
import { questionKey } from "./same-question.js";
import { suggestTerms } from "./terms.js";
import type { Assessment } from "./verdict.js";

/** What the app may show: no abstracts, no page text. */
export type PublicEvidence = Pick<Evidence, "searched_at" | "evaluated_at" | "complete" | "databases" | "coverage" | "queries"> & {
  /** How the claim was read: each idea with the names searched for. Not in records saved before Dec 28, 2026. */
  papers: Paper[]; trials: number; more_papers: number;
  /** The claim's ideas, each with the names searched for. Records saved before this was added don't have it. */
  ideas?: string[][];
};
export type StoredEvidence = Omit<Evidence, "records" | "others">;

const MAX_SHOWN = 80;
/** The part of a record people can open under Search Transparency. Pure. */
export function publicEvidence(e: StoredEvidence, a?: Assessment | null): PublicEvidence {
  const byId = new Map((a?.studies ?? []).map((s) => [s.pmid, s]));
  const papers = e.papers.map((p) => {
    const s = p.pmid ? byId.get(p.pmid) : undefined;
    return s ? { ...p, finding: s.finding, conflicting: s.conflicting, role: s.counted ? "direct" as const : "context" as const } : p;
  });
  const shown = [...papers.filter((p) => p.read), ...papers.filter((p) => !p.read)].slice(0, MAX_SHOWN);
  return {
    searched_at: e.searched_at, ...(a ? { evaluated_at: a.evaluated_at } : e.evaluated_at ? { evaluated_at: e.evaluated_at } : {}),
    complete: e.complete, databases: e.databases, coverage: e.coverage, queries: e.queries, ideas: e.ideas,
    papers: shown, trials: e.trials.length, more_papers: papers.length - shown.length,
  };
}

/** The search didn't work, which isn't the same as finding nothing. Nothing is rated from it. */
export class IncompleteSearch extends Error {
  constructor(public evidence: Evidence) { super("The search didn't finish"); this.name = "IncompleteSearch"; }
}
/** The databases that failed, for a message. */
export const failedNames = (e: Pick<Evidence, "databases">) => e.databases.filter((d) => d.status !== "ok").map((d) => d.name);
export const incompleteMessage = (e: Pick<Evidence, "databases">) =>
  `The search didn't finish: ${failedNames(e).join(" and ") || "a research database"} didn't answer. We can't give a fair verdict without it, so we aren't giving one. This doesn't mean there are no studies. Please try again in a few minutes.`;

const FRESH_MS = 12 * 3_600_000;
const memory = new Map<string, { at: number; evidence: Evidence }>();
const fullTexts = new Map<string, string>();
const keepText = (records: PubMedRecord[]) => {
  if (fullTexts.size > 500) fullTexts.clear();
  for (const r of records) if (r.fullText) fullTexts.set(r.pmid, r.fullText);
};
/** Puts back the open full text the readers saw, so the checker judges from the same text. */
export async function withFullText(records: PubMedRecord[], pmcids: Map<string, string> = new Map()): Promise<PubMedRecord[]> {
  return Promise.all(records.map(async (r) => {
    const t = fullTexts.get(r.pmid) ?? (pmcids.get(r.pmid) ? await fetchFullText(pmcids.get(r.pmid)!) : null);
    return t ? { ...r, fullText: t } : r;
  }));
}
export const _clearEvidence = () => { memory.clear(); fullTexts.clear(); };

export type EvidenceDeps = {
  admin?: SupabaseClient | null;
  /** For the suggested names. Left out: code's own list of names only. */
  ask?: AskFn | null;
  addSpend?: (usd: number) => Promise<void>;
  research?: (claim: string, opts: Parameters<typeof research>[2]) => Promise<Evidence>;
  searchDeps?: ResearchDeps;
  efetch?: typeof efetch;
  /** Skip saved records and search again. */
  fresh?: boolean;
  ms?: number;
};

async function load(admin: SupabaseClient, key: string): Promise<StoredEvidence | null> {
  const { data, error } = await admin.from("research_records").select("evidence, searched_at").eq("normalized_claim", key).maybeSingle();
  if (error || !data || Date.now() - Date.parse(data.searched_at) > FRESH_MS) return null;
  return data.evidence as StoredEvidence;
}

async function save(admin: SupabaseClient, e: Evidence): Promise<void> {
  const { records: _records, others: _others, ...stored } = e;
  const { error } = await admin.from("research_records").upsert(
    { normalized_claim: questionKey(e.claim), claim_text: e.claim, evidence: stored, searched_at: e.searched_at }, { onConflict: "normalized_claim" });
  // A missing table (migration 0013 not run yet) is expected. Anything else is worth a log line.
  if (error && !/research_records/.test(error.message)) console.warn(`Couldn't save the research record: ${error.message}`);
}

/** The evidence record for a claim: reused when it's fresh, searched for when it isn't. */
export function getEvidence(claim: string, deps: EvidenceDeps = {}): Promise<Evidence> {
  return deps.fresh ? find(claim, deps) : shared(`evidence:${questionKey(claim)}`, () => find(claim, deps));
}
async function find(claim: string, deps: EvidenceDeps): Promise<Evidence> {
  const key = questionKey(claim);
  if (!deps.fresh) {
    const hit = memory.get(key);
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.evidence;
    const saved = deps.admin ? await load(deps.admin, key).catch(() => null) : null;
    if (saved?.complete) {
      const read = saved.papers.filter((p) => p.read && p.pmid);
      const ids = read.map((p) => p.pmid!);
      const got = ids.length ? await (deps.efetch ?? efetch)(ids).catch(() => null) : [];
      if (got) {
        const pmc = new Map(read.filter((p) => p.text === "full text" && p.pmcid).map((p) => [p.pmid!, p.pmcid!]));
        const records = await withFullText(ids.flatMap((id) => got.find((r) => r.pmid === id) ?? []), pmc);
        keepText(records);
        const evidence: Evidence = { ...saved, records, others: [] };
        memory.set(key, { at: Date.now(), evidence });
        return evidence;
      }
    }
  }
  let terms = null;
  if (deps.ask) {
    const s = await suggestTerms(claim, deps.ask);
    terms = s.terms;
    if (s.usage) await deps.addSpend?.(costUsd({ input: s.usage.input_tokens, output: s.usage.output_tokens }));
  }
  const evidence = await (deps.research ?? ((c, o) => research(c, deps.searchDeps ?? realDeps(), o)))(claim, { depth: "full", terms, ms: deps.ms });
  keepText(evidence.records);
  // A search that didn't finish isn't kept, so the next try searches again.
  if (evidence.complete) {
    if (memory.size > 200) memory.clear();
    memory.set(key, { at: Date.now(), evidence });
    if (deps.admin) await save(deps.admin, evidence);
  }
  return evidence;
}
