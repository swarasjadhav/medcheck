// What each cited study found about a published claim, for "Why this rating?" on its page. It reads the
// notes saved with the claim's draft: two AI readers noted every study on their own, only what both agreed
// on was kept, and written rules (rubric.ts) turned that into the rating. Pure: no AI and no network here.
import type { Assessment } from "./verdict.js";

export type NotedStudy = {
  /** A PubMed ID, or a website's address. */
  pmid?: string; url?: string;
  finding: "supports" | "against" | "mixed" | "unclear";
  /** False for designs the rules never count, such as opinion-style reviews and case reports. */
  counted: boolean;
  link_only: boolean;
  /** A small effect, or one seen only in some people. */
  small_effect: boolean;
};
export type RatingNotes = {
  studies: NotedStudy[];
  /** Which written rule decided the rating (RULES), or null when it can't be told. */
  rule: string | null;
  /** Sentences of the explanation with the sources each one came from. */
  sentences: { text: string; pmids: string[]; urls: string[] }[];
};

type SavedDraft = {
  claim?: string;
  ai?: {
    trace?: unknown; websites?: { id?: string; url?: string }[]; assessment?: Assessment;
    cited?: { sentences?: { text?: string; pmids?: string[]; sites?: string[] }[] };
  };
};

const FINDINGS: Record<string, NotedStudy["finding"]> = { supports: "supports", contradicts: "against", "no effect": "against", mixed: "mixed", unclear: "unclear" };

// The last line of the trace, for each rule in rate() (rubric.ts). src/lib/why-rating.js words them for readers.
const RULES: [RegExp, string][] = [
  [/^Good evidence against/, "good_against"],
  [/consistently support it/, "good_for"],
  [/mostly found a small effect/, "small_effect"],
  [/good studies found an effect that is small/, "small_effect"],
  [/comes mostly from studies that only found a link/, "mostly_links"],
  [/no supporting review, guideline or set/, "no_review"],
  [/don't agree consistently enough/, "good_disagree"],
  [/no review, guideline or large trial supports it/, "weak_support"],
  [/only found a link, which can't show cause/, "only_links"],
  [/Only one study counted/, "single"],
  [/Only one study goes against/, "lone_against"],
  [/^Evidence is mixed/, "mixed"],
  [/^Too little good evidence|^Only studies whose design isn't counted/, "too_little"],
];

const LINE = /^(PMID|Website) (\S+): ([a-z ]+), weight ([\d.]+), (supports|contradicts|no effect|mixed|unclear)\b(.*)$/;

/** Reads one draft's notes. Null when it has none, or when its rating isn't the one on the page: the
 *  rating was changed for a reason, so the old notes no longer explain it and may be wrong. */
export function ratingNotes(draft: SavedDraft | null | undefined, claim: { claim: string; verdict: string }): RatingNotes | null {
  const trace = draft?.ai?.trace;
  if (!Array.isArray(trace) || draft?.claim !== claim.claim) return null;
  const lines = trace.filter((l): l is string => typeof l === "string");
  const last = lines.find((l) => /, so: (Strong|Limited|Unclear|Contradicts)$/.test(l));
  if (!last || last.split("so: ").pop()!.toLowerCase() !== claim.verdict) return null;
  const site = new Map((draft.ai?.websites ?? []).map((w) => [w.id, w.url]));
  const studies = lines.flatMap((l): NotedStudy[] => {
    const m = LINE.exec(l);
    if (!m) return [];
    const [, kind, id, , weight, direction, rest] = m;
    if (/not about this claim|not in people/.test(rest)) return [];
    const where = kind === "PMID" ? { pmid: id } : site.get(id) ? { url: site.get(id) } : null;
    if (!where) return [];
    return [{ ...where, finding: FINDINGS[direction], counted: Number(weight) > 0, link_only: /link only/.test(rest), small_effect: /small effect/.test(rest) }];
  });
  if (!studies.length) return null;
  const sentences = (draft.ai?.cited?.sentences ?? []).flatMap((s) => {
    const pmids = s.pmids ?? [], urls = (s.sites ?? []).map((id) => site.get(id)).filter((u): u is string => Boolean(u));
    return s.text && (pmids.length || urls.length) ? [{ text: s.text, pmids, urls }] : [];
  });
  return { studies, rule: RULES.find(([re]) => re.test(last))?.[1] ?? null, sentences };
}

/** The newest draft whose notes still explain the claim. */
export const notesFor = (drafts: SavedDraft[], claim: { claim: string; verdict: string }): RatingNotes | null =>
  drafts.reduce<RatingNotes | null>((found, d) => found ?? ratingNotes(d, claim), null);
