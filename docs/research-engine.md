# The research engine

How MedCheck finds studies, rates a claim, checks its citations and keeps published claims up to date.
Setup is in [ai-setup.md](ai-setup.md). The review that led to this is in
[research-engine-audit.md](research-engine-audit.md).

MedCheck is for education. It doesn't diagnose, prescribe or give personal advice, and questions about
someone's own health are stopped before any search.

## What works with AI off

| Works with no AI | Needs an AI service |
|---|---|
| Searching all the databases, for anyone, signed out | Reading each new study and noting what it found |
| Finding the claim we've rated in everyday words (`src/lib/match.js`), or saying it's only the closest one | |
| One sentence from each of up to 4 of the best studies, word for word (`key-findings.ts`), and a count of the research | |
| Sorting papers into closest, background and left out, with reasons | The verdict and confidence for a **new** claim (code works them out, but from those notes) |
| Search Transparency: databases, exact searches, counts, dates | Plain-language summaries, Ask answers, simpler words, translations, screenshots |
| "The search didn't finish" when a database fails | Drafting a new rating when important new research appears |
| Every published claim, its sources and its history | |
| The nightly check for new studies and retractions | |

With AI off, a new claim gets the list of studies and no verdict. Code doesn't guess a verdict from titles
or key words: "no evidence of harm" and "evidence of harm" share most of their words.

Claude can draft for the team in Review when `CLAUDE_TEAM_DRAFTS=true` (off by default). It never serves
visitors or the nightly check, and Gemini stays paused unless `GEMINI_ENABLED=true`.

To add another AI service later, write one function of the type `GenFn` in `api/_lib/gemini.ts` and return
it from `makeGen()`. Every AI call goes through it. Check the service's rules on users under 18, health
topics and data first, then run the accuracy test and the verdict benchmark before turning it on.

## 1. The search (`api/_lib/research.ts`)

1. **Ideas.** Code splits the claim into its ideas and adds other names papers use for each, in American and
   British spelling (`concepts.ts`). "Coffee stains teeth" becomes coffee + staining, discoloration... +
   teeth, dental, enamel... It knows over 200 everyday names ("Tylenol", "gum disease"), and asks
   PubMed for its own subject heading for each idea ("tiredness" is "fatigue"). When AI is on it may suggest more names. It never writes or runs a search.
2. **Searches.** PubMed gets up to 16: the ideas, reviews and guidelines, its own subject headings, studies
   that found **no effect**, Cochrane reviews, controlled trials, and wider ones when little turns up. A second
   round adds what PubMed lists as similar to the best matches. Europe PMC (best matches, and most cited), ClinicalTrials.gov and MedlinePlus are searched at the same time. OpenAlex joins if it has a key.
3. **Repeats.** Papers with the same PubMed ID, PMC ID or DOI are merged. A similar title alone never merges.
4. **Screening.** Each paper is direct, background or left out, with the reason. Retracted papers, papers
   with no abstract, and studies of man-made materials or of patients the claim doesn't mention are left out.
5. **Reading list.** The 40 best, with places kept for Cochrane and other reviews, the most cited papers and
   studies that found no effect. Being cited a lot only earns a place on the list. It never counts toward a
   rating. Abstracts are used whole. When one leaves out the result, open full text is read if there is any.

**Showing is not searching.** The list on screen is short. The search behind it isn't.

**Cut-off searches.** Each search records how many records matched and how many were taken. `cut_off` on a
database means there were more.

**Failures.** A busy database is asked again, up to 5 times, waiting longer each time. Each database is recorded as answered, partly answered or failed, with why (busy, too slow, down,
refused). If PubMed or Europe PMC can't be searched properly the record is marked incomplete: the app says
so and offers to search again, and nothing is rated, saved or counted as "no evidence".

| Setting (Vercel) | Default | What it limits |
|---|---|---|
| `RESEARCH_MAX_RECORDS` | 500 | PubMed records screened for one claim |
| `RESEARCH_MAX_SEARCHES` | 16 | PubMed searches for one claim |
| `RESEARCH_MAX_READ` | 40 | Studies the AI reads. This is what costs money. |

## 2. One record for everything (`evidence.ts`)

The list, the summary, the rating, the checker and the page all use the same record. It's kept for 12 hours,
in memory and in `research_records`. Abstracts and who searched are never saved.

The same question in other words shares one record and one answer (`same-question.ts`). "Does coffee stain
teeth?" and "Can coffee make my teeth yellow?" do. "Coffee never causes cancer" and "Coffee causes cancer"
don't, and neither do two claims about different people or amounts.

People who ask the same thing at the same moment share one search, and one paid answer (`once.ts`, table
`ai_work`). The list of articles is saved too, but never for a question about a person ("my son...").

**Spending** (`budget.ts`). `AI_DAILY_BUDGET_USD` caps the app's day and `AI_MONTHLY_BUDGET_USD` caps everything in
a month. At a cap new AI work stops, and searching, sources and saved answers carry on.

## 3. Verdict and confidence (`verdict.ts`)

- **Verdict:** Supported, Mostly Supported, Mixed Evidence, Mostly Contradicted, Contradicted, Insufficient
  Evidence.
- **Confidence:** High, Moderate, Low, Very Low. It starts from the best kind of study and drops a level for
  each problem: studies that disagree, a narrower group than the claim, few people, links that can't show
  cause, readers who disagreed, or a gap in the search. The numbers are in `CONFIDENCE_RULES`.

These are our own written rules. They are **not** a GRADE assessment, and there are no percentages. A trial that
is already inside a counted review isn't counted again as independent proof, and several papers from one
registered trial count once.

The four older ratings (Strong, Limited, Unclear, Contradicts) are still stored and still shown on claims rated
before. Those claims say "Confidence: not assessed yet". Nothing converts them automatically.

## 4. Citation checks (`verify.ts`, `numbers.ts`)

A draft fails if it cites a paper the search didn't find, a retracted paper, or a number that isn't in its
source; if a sentence isn't backed by what it cites; or if the text doesn't fit the rating. A failed draft goes to
the team. Search and nightly claims wait for a person unless `AI_SEARCH_AUTO_PUBLISH` or `AI_CRON_AUTO_PUBLISH` is `true`.

## 5. The nightly check (`monitor.ts`)

`/api/cron-draft?job=monitor` runs three times a night. It needs `CRON_SECRET` and migration 0013, and uses no AI.

- Asks PubMed whether any cited study was retracted, corrected or warned about, and Crossref for 30 a night.
- Searches for papers the databases **added** since the last check: every day for the 10 most saved claims,
  every 3 days for Unclear, 7 for Limited, 30 for Strong and Contradicts.
- Lists the news in Review > New research. A retracted study also puts a warning on the claim's page.
- A failed check is tried again the next night and never moves the "last checked" date forward.
- If `AI_CRON_ENABLED` is `true`, drafts up to `AI_RECHECK_DAILY` claims again. A person approves each.

It never changes a published claim.

## 6. Database (migration 0013)

| Table | Holds | Who can read it |
|---|---|---|
| `research_records` | The search record for each question | The team |
| `claim_watch` | When each claim was last checked and is next due | The team |
| `research_alerts` | New studies, retractions, corrections and warnings | The team, who can also close them |
| `ai_work` | Answers being written right now. Rows last a minute or two | Nobody but the server |
| `claim_history` | What changed on a claim and when, added by a trigger | Everyone, for published claims |

Only the server writes them. No existing table or row changes. The app works without the migration, but then
nothing is saved between searches, and there's no history and no nightly check.

To run it: Supabase > SQL Editor > paste `supabase/migrations/0013_research_records.sql` > Run. Do it on a test
project first. The lines that undo it are at the top of the file.

To check it: open Review > New research. After the first night, `select count(*) from claim_watch;` shows a
number above 0. In Vercel > Cron Jobs you can also run the job once by hand.

## 7. The benchmark (`benchmark/`)

100 claims: 20 supported, 20 contradicted, 15 mixed, 15 with too little evidence, 10 that depend on who, 10
exaggerated and 10 complex.

| Test | How | Needs |
|---|---|---|
| Search | `npx tsx scripts/benchmark.ts retrieval` | Nothing (about 12 minutes) |
| Verdicts and citations | `npx tsx scripts/benchmark.ts verdict` | An approved AI service. Costs money. |
| Outages | `node --import tsx --test tests/research.test.ts` | Nothing |
| Citation rules | `node --import tsx --test tests/verdict.test.ts` | Nothing |

Results are in `benchmark/results`.

**The expected answers are drafts written by an AI.** Before the verdict test means anything, someone
qualified (a health teacher, librarian, nurse, doctor or researcher) has to go through `benchmark/claims.json`,
fix the category of each claim, add the papers a good search must find, and put their name in `reviewed_by`.

Papers marked `held_out` were picked before the search was adjusted and were never used to adjust it. Judge the
search by those.

**Search results, Dec 28, 2026** (with AI off, so no suggested names; no NCBI key). Every search finished.
"Before" is the search as it was on Dec 27. A key paper is one a good search must find.

| Key papers | Before: found, on the reading list | Now: found, on the reading list |
|---|---|---|
| `held-out-3`: never used to adjust the search | 7 of 16, 6 of 16 | 13 of 16, **12 of 16** |
| `held-out-2`: seen while adjusting it | 10 of 21, 6 of 21 | 21 of 22, 19 of 22 |
| `claims`, the 100 claims: seen while adjusting it | 39 of 45, 35 of 45 | 44 of 45, 40 of 45 |

Judge the search by the first row: on a new claim, expect it to miss about one key paper in four. It takes a
median of 10 to 13 seconds, up from 4 to 6. All three sets have now been seen, so pick new papers before
adjusting the search again (`--set <name>` runs `benchmark/<name>.json`). Sixteen papers is a small sample.
