// Fakes so the tests make no network calls and spend no money.
import type { AskFn } from "../api/_lib/agent.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";
import type { ResearchDeps } from "../api/_lib/research.js";

export const RECORDS: PubMedRecord[] = [
  { pmid: "11111111", title: "Review A", journal: "J1", year: 2024, publicationTypes: ["Meta-Analysis"], abstract: "Abstract A" },
  { pmid: "22222222", title: "Trial B", journal: "J2", year: 2022, publicationTypes: ["Randomized Controlled Trial"], abstract: "Abstract B" },
  { pmid: "33333333", title: "Trial C", journal: "J3", year: 2021, publicationTypes: ["Randomized Controlled Trial"], abstract: "Abstract C" },
];

export const SUPPORTING_NOTES = [
  { pmid: "11111111", design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "supports", relevant: true },
  { pmid: "22222222", design: "rct", humans: true, sample_size: 200, direction: "supports", relevant: true },
  { pmid: "33333333", design: "rct", humans: true, sample_size: 150, direction: "supports", relevant: true },
];

export const GOOD_SUMMARY = {
  short: "Good studies find that this helps.",
  sentences: [{ text: "A review of studies found a benefit.", pmids: ["11111111"] },
              { text: "Two trials found the same.", pmids: ["22222222", "33333333"] }],
  limitations: [{ text: "The trials were short.", pmids: ["22222222"] }],
  would_change: "Longer trials finding no benefit.",
};

const usage = { input_tokens: 1000, output_tokens: 200 };

/** A fake AI that answers each step from a table. Records every prompt it was sent. */
export function fakeAsk(answers: Partial<Record<string, unknown | unknown[]>>, log: { step: string; prompt: string; system: string }[] = []): AskFn {
  const counts: Record<string, number> = {};
  return (async (step: string, _schema: unknown, system: string, prompt: string) => {
    log.push({ step, prompt, system });
    // Unless a test sets the second reader's answer, the second reader agrees with the first one.
    const a = step === "check_notes" && !(step in answers) ? secondReaderAgrees(answers) : answers[step];
    if (a instanceof Error) throw a;
    const n = (counts[step] = (counts[step] ?? 0) + 1);
    const data = Array.isArray(a) && step !== "notes" ? a[Math.min(n - 1, a.length - 1)] : a;
    if (data instanceof Error) throw data;
    return { data, usage };
  }) as AskFn;
}

/** The second reader's answer when it notes every study and page the same way as the first reader. */
export function secondReaderAgrees(answers: Partial<Record<string, unknown>>) {
  const first = (x: unknown) => (Array.isArray(x) ? x[0] : x) as { studies?: unknown[]; pages?: unknown[] } | undefined;
  const notes = answers.notes, site = first(answers.site_notes);
  const studies = Array.isArray(notes) ? notes.flatMap((n) => (n as { studies?: unknown[] }).studies ?? []) : first(notes)?.studies ?? [];
  return { category: "general_health_claim", studies, websites: site?.pages ?? [] };
}

/** Fake databases for the research engine: everything answers, nothing is found, unless a test says so. */
export const fakeSearch = (over: Partial<ResearchDeps> = {}): ResearchDeps => ({
  esearch: async () => ({ count: 0, pmids: [] }), efetch: async () => [], europepmc: async () => ({ count: 0, hits: [] }),
  trials: async () => [], medlineplus: async () => [], openalex: null, web: null, fullText: null, ...over,
});
