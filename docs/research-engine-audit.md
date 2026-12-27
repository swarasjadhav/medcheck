# Research engine audit (Dec 27, 2026)

Written before any code was changed. It looks at `main` at `ac3011d` plus open PR 20
(`claude/project-thread-gn5k4p`), which this work builds on. Everything below was read in the code
or tried against the real services; where something couldn't be checked, it says so.

## 1. What already works

- Direct search of PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov with no account and no AI
  (`api/check-sources.ts`). The live site answered "Does coffee stain teeth?" with 13 links.
- Safety gate before anything else: doses, emergencies, personal symptoms, diagnosis and treatment
  questions never reach the AI (`safety.ts`, `answer.ts`).
- Two different AI models note every study separately, and code works out the rating from what both
  agree on (`agent.ts`, `rubric.ts`). The AI never picks the rating.
- Code rejects any sentence that cites a study the search didn't return. A second AI then re-reads
  the cited abstracts fresh from PubMed and judges every sentence (`verify.ts`).
- Per-person limits, a daily spending cap, separate caps for the nightly job, sign-in checks on every
  AI route, a secret on the scheduled route, and row level security on every table.
- An accuracy test of 20 team claims plus trick questions, runnable from the Review screen.

## 2. The limits listed in the review, checked one by one

| Limit | Still there? | Where |
|---|---|---|
| Few PubMed results | Yes: 6 shown, 10 read, 15 rated | `quicklinks.ts` `MAX_LINKS`, `MAX_READ`, `MAX_DIRECT_STUDIES` |
| Europe PMC only returns PubMed records | Yes, on purpose | `europepmc.ts`, `SRC:MED` |
| ClinicalTrials.gov limit | Yes: 10 fetched, 3 kept | `clinicaltrials.ts` |
| Abstracts cut at 1,200 characters | Yes for the summary. The rating reads whole abstracts | `quicklinks.ts` `MAX_TEXT` |
| Time limits | Yes: 8 s, 9 s and 15 s in different places | `quicklinks.ts` |
| Separate evidence paths | Yes: the quick list, the summary and the rating each search again | `findQuickLinks`, `collectSources`, `findDirectEvidence` |
| Failures look like "no results" | Yes: a timeout or error becomes an empty list | `withTimeout(..., [])`, `check-sources.ts` catch |
| AI search terms | Removed on Dec 17 by the team's choice; only a fixed synonym list is left | `concepts.ts`, `codeSearchOnly` |
| Re-checking old claims | Missing. The nightly job only drafts new claims | `cron-draft.ts` |
| Retractions and corrections | Missing. PubMed's retraction notes are downloaded and ignored | `pubmed.ts` `parsePubMedXml` |
| Publishing without a person | Yes: `AI_SEARCH_AUTO_PUBLISH` is on unless set to `false`. The database switch must also be on | `drafts.ts` |

The missing coffee studies were tried directly. With synonyms, PubMed ranks PMID 34160286 (2021) 73rd
and PMID 6944481 (1981) 176th out of 486. No list of 6 or 15 could have shown them, so the fix is a
much deeper search with our own ranking, not a slightly longer list.

## 3. What only partly works

- Synonyms: about 60 hand-written groups. A claim outside them gets literal words only.
- "Direct" and "related" exist in the summary, but nothing marks conflicting studies.
- Limited, Unclear and so on mix two questions: what the evidence says, and how sure we are.
- The person is told what was searched, but not how much was found, dropped or failed.

## 4. What is missing

A stored evidence record per claim, history of past verdicts, monitoring, retraction checks, preprint
labels, full text, trial populations and outcomes, a reference set for judging the search, search
transparency in the app.

## 5. What is duplicated

Three search paths with three sets of limits; two MedlinePlus lookups with different words; the web
search runs once for the summary and again for the rating.

## 6. Risks to scientific accuracy

1. The summary and the rating can be based on different studies.
2. A PubMed outage can read as "no studies found". (The rating step handles a full PubMed outage; the
   list, the summary and Europe PMC don't.)
3. The results or conclusion can be cut off before the AI reads them.
4. A retracted study counts like any other.
5. A review and the trials inside it count as separate confirmations.
6. English-only and abstract-only filters hide studies without saying so.
7. A claim can go public with no person reading it.

## 7. Performance and cost

- Search is free; only NCBI's speed limit matters (3 requests a second, 10 with a key). Fetching 200
  abstracts is one request, so a deep search costs seconds, not money.
- The AI is the cost. The deep search must be cut down by code before the AI reads anything.
- All 12 functions allowed on Vercel's free plan are used, so new routes have to live in existing files.

## 8. What to improve without replacing anything

One search module used by the list, the summary, the rating and the monitor. Keep the safety gate, the
two readers, the checker, the four stored ratings (published claims and the quiz use them) and the
review queue. Add the verdict and confidence beside the stored rating.

## 9. Conflicts found, and how they are handled

- **"The AI never searches" (team decision, Dec 17) and "AI-generated scientific terminology" (this
  brief).** The AI may now suggest other names for the claim's own ideas. Code cleans them, writes every
  search and runs it. The public list still uses no AI. The consent text says so, and everyone is asked
  again.
- **Six verdicts and four stored ratings.** The six come from the same rules and are stored beside the
  four, so nothing published changes.
- **Auto-publishing.** `AI_SEARCH_AUTO_PUBLISH` now has to be turned on. The nightly switch is a live
  setting, so it isn't touched here.

## 10. Sources considered and not added

| Source | Decision |
|---|---|
| Cochrane | No open API for its library. Its reviews are in PubMed, so they get a search of their own there. |
| WHO, CDC, FDA | No API for health guidance pages. Reached through the existing trusted-website search (`TAVILY_API_KEY`). |
| OpenAlex | Needs a free key since February 2026. Built in, off until `OPENALEX_API_KEY` is set. |
| Crossref | Used for corrections and retractions by DOI (it carries the Retraction Watch data). |
| Semantic Scholar | Not added: some of its data is licensed for noncommercial use only, and it needs an approved key. |
| Google Scholar | No API and no bulk access. A "Search Google Scholar" link only. |
