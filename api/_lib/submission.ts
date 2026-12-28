// "Add a claim": what the server checks before a person's claim goes to the team's Review list.
// No AI is used and nothing here publishes. The claim, rating and links go through the same checks as
// the form (src/lib/add-claim.js), then the safety gate, then each link is looked up:
//   - PubMed: the study must exist. Its real title, journal and year are used, and a study that was
//     withdrawn (retracted) is refused.
//   - Other trusted sites: our server opens the page for its title. Some sites block that, so a page
//     that won't open is only marked for the team.
import { checkAddClaim, pmidFrom } from "../../src/lib/add-claim.js";
import type { Rating } from "./rubric.js";
import { pubmedUrl, studyTypeFromPubMed, type PubMedRecord } from "./pubmed.js";
import { adviceKind, gate } from "./safety.js";
import { isEmergency } from "../../src/lib/emergency.js";
import { titleFrom } from "./sites.js";

/** How many claims one person can send in 24 hours. */
export const PER_DAY = 5;

export type Errors = Partial<Record<"name" | "school" | "claim" | "rating" | "note" | "links", string>>;
export type AddedSource = { title: string; publisher: string | null; year: number | null; url: string; pmid: string | null; study_type: string | null; opened: boolean };
export type Submission = { name: string; school: string; claim: string; rating: Rating; note: string; sources: { url: string; name: string }[] };

/** Everything that can be checked without the network. Pure. */
export function precheck(raw: unknown): { ok: true; sub: Submission } | { ok: false; errors: Errors } {
  const { errors, value } = checkAddClaim(raw) as { errors: Errors; value: Submission | null };
  const g = gate((raw as { claim?: unknown })?.claim);
  // Emergency numbers and the no-doses answer come before any note about how the form is filled in.
  if (!g.ok && (g.kind === "emergency" || g.kind === "dosing" || !errors.claim)) errors.claim = g.message;
  else if (g.ok && !errors.claim && adviceKind(g.text)) {
    errors.claim = "Write it as something people say in general, not about your own health or what you should take. For example: \"Honey helps a cough\".";
  }
  const note = (raw as { note?: unknown })?.note;
  const noteGate = isEmergency(note) ? gate(note) : null;
  if (noteGate && !noteGate.ok) errors.note = noteGate.message;
  if (Object.keys(errors).length || !value || !g.ok) return { ok: false, errors };
  return { ok: true, sub: { ...value, claim: g.text } };
}

export type LookupDeps = { pubmed: (pmids: string[]) => Promise<PubMedRecord[]>; readPage: (url: string) => Promise<string | null> };

/** Finds each link's title and checks PubMed studies. A PubMed outage throws: the person tries again. */
export async function lookUpSources(sub: Submission, deps: LookupDeps): Promise<{ sources: AddedSource[]; error?: string }> {
  const pmids = sub.sources.map((s) => pmidFrom(s.url)).filter((p): p is string => Boolean(p));
  const records = new Map((pmids.length ? await deps.pubmed(pmids) : []).map((r) => [r.pmid, r]));
  const sources: AddedSource[] = [];
  for (const [i, found] of (await Promise.all(sub.sources.map(async (s) => (pmidFrom(s.url) ? null : deps.readPage(s.url))))).entries()) {
    const s = sub.sources[i];
    const pmid = pmidFrom(s.url);
    if (!pmid) {
      sources.push({ title: found ? titleFrom(found, s.name, s.url) : s.name, publisher: s.name, year: null, url: s.url, pmid: null, study_type: null, opened: Boolean(found) });
      continue;
    }
    const r = records.get(pmid);
    if (!r) return { sources: [], error: `PubMed doesn't have a study with the number ${pmid}. Please check that link.` };
    if (r.notice?.kind === "retracted") return { sources: [], error: `The study "${r.title}" was withdrawn by its journal, so it can't be used as a source.` };
    sources.push({ title: r.title, publisher: r.journal || null, year: r.year, url: pubmedUrl(pmid), pmid, study_type: studyTypeFromPubMed(r.publicationTypes) || null, opened: true });
  }
  return { sources };
}

/** What goes on the Review list. The team writes the answer: publish_draft in the database refuses a
 *  claim with an empty one. `submission` is for the team only and is never copied to the published claim. Pure. */
export const submissionContent = (sub: Submission, sources: AddedSource[]) => ({
  claim: sub.claim, aliases: [], verdict: sub.rating, short: "", explanation: "", limitations: "", would_change: "", caution: null,
  sources, submission: { name: sub.name, school: sub.school, rating: sub.rating, note: sub.note },
});
