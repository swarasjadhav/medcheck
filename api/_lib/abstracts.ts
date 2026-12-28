// The text of a study the AI reads: the whole abstract, results and conclusions first when it is very
// long, plus the open full text's results when the abstract leaves them out.
import type { PubMedRecord } from "./pubmed.js";

/** Longer than nearly every abstract, so almost none are cut. */
export const MAX_ABSTRACT = 4000;

/** Pure. When an abstract is over the limit, its background and methods are cut, never its results. */
export function abstractFor(r: Pick<PubMedRecord, "abstract" | "sections" | "fullText">, max = MAX_ABSTRACT): string {
  let text = r.abstract;
  if (text.length > max && r.sections?.length) {
    const key = (l: string) => /RESULT|CONCLUSION|FINDING/.test(l);
    const main = r.sections.filter((s) => key(s.label)).map((s) => `${s.label}: ${s.text}`).join(" ");
    const rest = r.sections.filter((s) => !key(s.label)).map((s) => `${s.label}: ${s.text}`).join(" ");
    text = `${rest.slice(0, Math.max(0, max - main.length - 1))} ${main}`.trim().slice(0, max);
  } else if (text.length > max) {
    // No headings: the findings are at the end.
    text = `${text.slice(0, max * 0.4)} [...] ${text.slice(-max * 0.55)}`;
  }
  return r.fullText ? `${text}\nFROM THE OPEN FULL TEXT: ${r.fullText}` : text;
}
