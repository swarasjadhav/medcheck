# Setting up the new database, PubMed and the AI

Nothing here is live until you do these steps. Do them on a **Supabase test project** first, not the live one.

## 1. Database (Supabase → SQL Editor)

Run these files in order, each one once:

1. `supabase/schema.sql` (already done if accounts work)
2. `supabase/migrations/0002_claims.sql` (claims and sources tables)
3. `supabase/migrations/0003_review.sql` (drafts, approvals, requests, reports)
4. `supabase/migrations/0004_ai.sql` (AI drafts, consent, daily limits)
5. `supabase/migrations/0005_translations.sql` (Spanish, for later)
6. `supabase/migrations/0006_ai_checked.sql` (the AI double-check and the 2-report pause)
7. `supabase/migrations/0007_answers_and_volunteers.sql` (AI answers and volunteers)
8. `supabase/migrations/0008_lock_trigger_functions.sql` (locks internal functions)
9. `supabase/migrations/0013_research_records.sql` (research records, the nightly check for new studies and retractions, and each claim's history; see docs/research-engine.md)

Leave out `0010_nightly_auto_publish.sql`: it lets nightly claims publish without a person.

Then add each team member (they sign up in the app first; find their id in Authentication → Users):

```sql
insert into public.team_members (user_id, role) values ('THEIR-USER-ID', 'admin');
```

To test the access rules on your laptop with Postgres installed:
`PSQL="psql -h localhost" supabase/tests/run.sh` (it makes and deletes its own test database).

## 2. Copy the 21 claims into the database

```bash
export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
export SUPABASE_SECRET_KEY=sb_secret_...
npx tsx scripts/migrate-claims.ts
```

The app keeps the built-in 20 as a backup, so it still works offline or if Supabase is down.

## 3. Keys (never commit these, never put them in a VITE_ variable)

| Setting | Where it comes from |
|---|---|
| `NCBI_API_KEY`, `NCBI_EMAIL` | NCBI account → API Key Management. Free. Strongly recommended now: the article search runs for every visitor, and without a key all of Vercel shares NCBI's limit of 3 requests a second. With a key MedCheck gets its own 10 a second. |
| `CLAUDE_TEAM_DRAFTS` | Leave unset until an adult has set up the Anthropic account. `true`, together with `ANTHROPIC_API_KEY`, lets the team's Review tools draft with Claude. Visitor features and the nightly job don't use this switch. See "Turning on Claude for team drafts" below. |
| `CLAUDE_PUBLIC_SUMMARIES` | Leave unset. `true`, with `ANTHROPIC_API_KEY`, `AI_ANSWERS_ENABLED` and the database switch, gives signed-in people a short Claude summary for a claim MedCheck hasn't rated. See "Turning on Claude summaries for everyone" below. |
| `CLAUDE_SUMMARIES_PER_DAY` | Optional. New summaries one person can ask for in a day. Default 10. Saved summaries don't count. |
| `ANTHROPIC_API_KEY` | From the Claude Console. The account must belong to a parent or teacher. Server only, never in a `VITE_` variable. |
| `GEMINI_ENABLED` | Leave unset. Gemini has been paused since Dec 27, 2026, because Google's Gemini API terms don't allow apps that people under 18 are likely to use. Unless this is `true`, no part of MedCheck calls Gemini, including the team-only tools that `AI_ANSWERS_ENABLED` and `AI_CRON_ENABLED` don't stop. |
| `GEMINI_API_KEY` | Google AI Studio, see "Getting the Gemini key" below. A parent or teacher owns the account. Server only. |
| `GEMINI_MODEL` | Optional. Leave empty for `gemini-3.1-flash-lite`, the cheapest model new API keys can use. (Google closed `gemini-2.5-flash-lite` to new users.) |
| `GEMINI_CHECKER_MODEL` | Optional. Leave empty for `gemini-3.5-flash-lite`. See docs/ai-double-check.md. |
| `GEMINI_MIN_GAP_MS` | Optional. Leave empty on Google's free tier: calls to each model start at least 4,500 ms apart (about 13 a minute). Set `0` on the paid tier. |
| `GEMINI_SITE_SEARCH` | Optional. `off` (default) uses PubMed and MedlinePlus only. `on` adds a Google search limited to the trusted sites. Read "Google search of trusted sites" below first. |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys |
| `AI_DAILY_BUDGET_USD` | Your choice. Default 0.5 (at most about $15 a month). |
| `AI_ANSWERS_ENABLED` | Leave `false` until the accuracy test passes. Turns on every AI feature (answers, chat, screenshots, simpler words, translation). |
| `AI_DAILY_LIMIT_PER_USER` | AI answers and screenshot checks per person per day. Start with 3. |
| `AI_CRON_ENABLED` | Leave `false` until the accuracy test passes. See "The nightly AI job" below. |
| `AI_SHOW_ANSWERS_NOW` | Set `false` for the first release: an AI rating is hidden until a team member approves it. Left empty it is on: a checked AI summary and rating is shown to the person right away, labeled "not yet reviewed by the MedCheck team", and still goes to the team's review queue. |
| `TAVILY_API_KEY` | Optional and free. When PubMed and the other databases find fewer than 5 studies on a claim, MedCheck's own code searches the web for pages on the trusted health sites in `src/lib/trusted-sites.js` (CDC, NIH, Mayo Clinic, NHS, Harvard Health and others) and the AI summarizes them with the studies. Get a free key at https://app.tavily.com (no credit card). The free plan gives 1,000 searches a month (checked Dec 24, 2026). It can't charge anything: when the searches run out, Tavily refuses, the web search pauses for an hour, and the app keeps using the research databases alone. Don't turn on pay-as-you-go in Tavily. A thin claim uses 1 search (rarely 2), and summaries are cached for 12 hours. Leave it empty to turn the web search off. Google's own search API can't be used: it's closed to new customers and shuts down on January 1, 2027. |
| `BRAVE_SEARCH_API_KEY` | Optional, used only when `TAVILY_API_KEY` is empty. Brave Search needs a credit card: $5 of free credit a month, then $5 per 1,000 searches. |
| `AI_SEARCH_AUTO_PUBLISH` | Leave empty or `false`: every claim a person searches or submits waits for a team member. Only `true` turns it on: a claim a person searches or submits is added to MedCheck at once when it passes every check (general health claim, AI double-check passed, database switch on with a passed accuracy test), labeled "Summarized by AI", and pauses after 2 reports. The team still sees it. |
| `AI_CRON_DAILY_CLAIMS` | New claims the nightly job finds and drafts a night. Default 25. |
| `AI_CRON_DAILY_IDEAS` | Ideas from the idea list the nightly job drafts a night, before it looks for new claims. Default 25, at most 50. Set 0 to skip the idea list at night. |
| `AI_MONTHLY_BUDGET_USD` | The cap for all AI work in a calendar month (UTC), the nightly jobs and the idea list included. Default 20. If the spending can't be read, nothing is spent. These are our own estimates, so set a hard limit in the AI service's billing page too. |
| `AI_CRON_DAILY_BUDGET_USD` | The nightly job's own daily cap. Default 1. It doesn't count toward `AI_DAILY_BUDGET_USD`. |
| `AI_IDEA_LIST_BUDGET_USD` | The spending cap for "Draft every idea" in Review, for the whole run. Default 6. It doesn't count toward `AI_DAILY_BUDGET_USD`. |
| `AI_CRON_AUTO_PUBLISH` | Leave `false`. `true` publishes nightly claims that pass the AI double-check without waiting for the team. See "Publishing without the team" below. |
| `AI_RECHECK_DAILY` | Published claims the nightly check may draft again when new studies could change the rating. Default 3, at most 20. Works only while `AI_CRON_ENABLED` is `true`, and each draft waits for a person. |
| `RESEARCH_MONITOR` | Optional. `off` stops the nightly check for new studies and retractions. It uses no AI. |
| `RESEARCH_MAX_RECORDS`, `RESEARCH_MAX_SEARCHES`, `RESEARCH_MAX_READ` | Optional limits for one claim's search: records screened (500), PubMed searches (16) and studies read by the AI (40). See docs/research-engine.md. |
| `OPENALEX_API_KEY` | Optional and free, from openalex.org. Adds one more index to the search. Without it OpenAlex isn't searched. |
| `CRON_SECRET` | Needed for the nightly jobs. A long random password you make up, for example from `openssl rand -hex 32`. |

Add them in Vercel → Project → Settings → Environment Variables, and in your terminal when you run scripts.
If you used MedCheck with Anthropic before, delete `AI_CHECKER_MODEL` and `AI_WEB_SEARCH`; nothing reads them now.

### Turning on Claude for team drafts

A parent or teacher does steps 1 to 3, because the account and the payment are theirs.

1. Create an account at https://platform.claude.com and read the commercial terms and the usage policy.
2. On the Billing page, buy credits (the minimum is $5) and leave auto-reload off, so it can't spend more than that.
3. Create an API key. In Vercel, add it to Production as a sensitive variable called `ANTHROPIC_API_KEY`. Don't send it in a chat or an email.
4. Add `CLAUDE_TEAM_DRAFTS` = `true` to Production and redeploy. Leave `AI_ANSWERS_ENABLED`, `AI_CRON_ENABLED` and `GEMINI_ENABLED` off.
5. Update `website/ai.html` and `website/privacy.html`, which say AI writing is paused, to name Claude and say what it is used for.
6. In the app, run Review > Accuracy test. Don't publish anything Claude drafted until the test passes.

Drafts use Claude Haiku 5.5 ($0.10 in and $0.50 out per million tokens) and the double-check uses Claude Sonnet 5.6 ($2 and $10). `AI_DAILY_BUDGET_USD` (default $0.50) limits a day's drafts, and `AI_IDEA_LIST_BUDGET_USD` (default $6) limits "Draft every idea". To stop at any time, set `CLAUDE_TEAM_DRAFTS` to `false` and redeploy.

### Turning on Claude summaries for everyone

Someone who checks a claim MedCheck hasn't rated gets 2 or 3 short sentences on what the studies found,
with links. **Detailed** adds findings for and against, limits, and what could change the answer.
**Research** adds how the studies were done and the sources. All three are written in one go from the same
studies. No rating: those wait for the team. It is off until all of this is done, in this order.

1. An adult finishes "Turning on Claude for team drafts" above, including a passed accuracy test.
2. The same adult reads Anthropic's [rules for apps that serve minors](https://support.claude.com/en/articles/9307344) and the FTC's [child-privacy plan](https://www.ftc.gov/business-guidance/resources/childrens-online-privacy-protection-rule-six-step-compliance-plan-your-business), then checks and corrects the draft child-privacy statement.
3. Put the approved statement in `website/privacy.html`, replace that page's Gemini wording, and update `website/ai.html`. Deploy the website before the next steps.
4. Try it where only the team can see it. In Vercel, add these to **Preview** only: `ANTHROPIC_API_KEY` (sensitive), `CLAUDE_PUBLIC_SUMMARIES` = `true` and `AI_ANSWERS_ENABLED` = `true`. Preview also needs the Supabase settings.
5. Run the line the accuracy test shows in Supabase (SQL Editor). This is the database switch. Production stays off, because its own settings are still off.
6. Redeploy the preview. Sign in, look up 20 claims MedCheck hasn't rated, and open the sources behind every sentence, in all three views. Go on only if every sentence matches its sources. The accuracy test covers the team's drafts, not these summaries, so don't skip this.
7. Add `CLAUDE_PUBLIC_SUMMARIES` = `true` to **Production**, change `AI_ANSWERS_ENABLED` to `true` there, and redeploy. Leave `GEMINI_ENABLED`, `AI_CRON_ENABLED` and `AI_SEARCH_AUTO_PUBLISH` off.
8. Each week, a team member reads Review > Requests and Review > Reports. Both show the summary people saw.

**To stop at any time:** set `CLAUDE_PUBLIC_SUMMARIES` to `false` and redeploy.

What it does to keep people safe:

- Only signed-in people who agreed and gave a birth month that makes them 13 or older. The month isn't saved.
- Emergencies get the emergency numbers. Doses, questions about someone's own health, and names or contact details are stopped by code before anything is sent.
- Claude writes from the studies the search found. Code drops a sentence with a source or number it can't find, or that reads as advice or a verdict. A second Claude model then drops what the sources don't back up.
- Every summary says it was written by AI and not checked by the team, explains how to use it safely, and can be reported. One report hides it until someone on the team marks it "Fixed" (a new one gets written) or "No change needed" (it comes back).

What happens to the words people type: before this, a visitor's words never went to Claude. With it on, and
only after that person agrees, the claim goes to Claude without their name or email. The claim and its
summary are kept for 180 days with no account attached, and the claim goes to Review > Requests once, so
the library grows from real searches. The team can then draft it with Claude. A claim with words like
"my" or "her" still gets a summary, but its words aren't kept or sent to the team.

Cost: about 2 to 5 cents for a new question (an estimate until it has run with a real key), and nothing
for a saved one. `AI_DAILY_BUDGET_USD` stops new summaries and team drafts together once the day's total
is reached, and `AI_MONTHLY_BUDGET_USD` (default 20) stops new summaries once the month's total is. Both use
our own cost estimates, so set a hard limit on the Claude account's billing page too. Searching, sources and saved
summaries keep working. When people ask the same thing at the same moment, one summary is written and shared.
Across servers that needs the `ai_work` table from migration 0013; without it, two could be written.

### The research search (no AI, no key needed)

When someone taps **Search the research**, code searches PubMed, Europe PMC, ClinicalTrials.gov and
MedlinePlus, removes repeats, screens every record and lists the closest ones. It needs no account and
no AI, so it works while every AI feature is off. How it works, its limits and how it's tested are in
[research-engine.md](research-engine.md).

### Source summaries for every search (AI)

For a signed-in person who agreed to the AI, one AI call (`api/_lib/digest.ts`) reads the sources the
search found, says in a sentence or two what each one found, and writes a short summary that cites them
by number. Code drops any line that cites a source the search didn't find, has a number the source
doesn't have, or reads as a dose or advice. It counts toward `AI_DAILY_BUDGET_USD` but not the person's
`AI_DAILY_LIMIT_PER_USER`. The same question, also in other words, reuses one answer for 12 hours.

### Getting the Gemini key

1. A parent or teacher signs in at aistudio.google.com with their Google account.
2. Click **Get API key**, then **Create API key**, and copy it.
3. In Vercel → Project → Settings → Environment Variables, add `GEMINI_API_KEY` with that value, for Production and Preview. Mark it Sensitive.
4. Never put it in the app, a `VITE_` variable or the repo.

Free tier or paid: on Google's free tier there's no bill, but there are daily limits (Google AI Studio shows them on its rate-limit page), and Google may use what's sent to improve its products. The app tells people this before anything is sent. If you outgrow it, turning on billing for the key's Google Cloud project moves it to the paid tier, where Google doesn't use the data that way. Set a budget alert in Google Cloud if you do.

### Google search of trusted sites (optional)

`GEMINI_SITE_SEARCH=on` is the older option and lets the AI run the search, so leave it off and use `TAVILY_API_KEY` instead, where our code searches. With `GEMINI_SITE_SEARCH=on`, Gemini searches Google for pages on CDC, NIH, WHO, FDA, Mayo Clinic, Cleveland Clinic, NHS and Cochrane. Code throws away any result not on that list, opens each page itself, and copies the quotes from the page, so the AI's own words never become a source. Google's pricing page (checked Dec 12, 2026) lists free daily searches that differ by model and tier; check its current numbers for Gemini 3.1 Flash-Lite before turning this on. Google has extra terms for search results (for example about showing its search suggestions and storing results). A parent should read the Gemini API terms before turning this on. It's off by default.

## 4. Run the tests (free, no keys needed)

```bash
npm install
npm test          # more than 350 tests: direct article search (PubMed, Europe PMC, ClinicalTrials.gov, MedlinePlus), safety gate, rubric, PubMed, trusted websites, Gemini, drafter, checker, AI answers, screenshots, simpler words, translation, myth quiz, nightly job and idea list, instant links, volunteer forms, widget, no em dashes
npm run typecheck
npm run build
```

## 5. The accuracy test (free on Google's free tier, within its daily limits)

Easiest way: open `https://YOUR-SITE/review` on the web, signed in as a team member, and open the **Accuracy test** tab. Press **Run the accuracy test** and keep the page open (about 20 to 45 minutes). It runs on the server with the Gemini key, changes nothing, and shows Passed or Not passed with every summary and its sources. If it passed and the summaries look right, it shows the one line to paste into Supabase (SQL Editor, then Run) to turn the AI on. The server never turns the AI on by itself.

If the connection drops (the browser says "Failed to fetch") or Vercel times out, the test waits and tries that claim twice more before it stops. Finished claims are saved in that browser after each one, so a stopped test shows **Continue from claim N** and doesn't spend Google's daily limit on the same claims again. If the app was updated since those results were saved, it says so: start over for a result that reflects the latest AI. The page also asks the browser to keep the screen on during the test. If PubMed, the study database, is busy or down for a claim, MedCheck runs that search again; if it still can't reach PubMed, the test waits a minute and reruns the claim instead of scoring it as "no evidence". A Gemini step that takes more than a minute, or a Google server error, is tried once more; if the claim still fails, the test waits a minute and reruns it (up to 3 times). Google's daily free limit isn't retried: the page says it resets at midnight Pacific time (2 AM Central). Continue shows after any stop, even at claim 1. An `NCBI_API_KEY` (free, from an NCBI account) gives MedCheck its own PubMed limit instead of sharing one with other sites on Vercel.

After a full run finishes, the tab offers **Practice: retest the N that didn't match**. It reruns only the claims whose rating didn't match the team (and any tricky claim that got through), each with the same PubMed studies it found the first time, so it uses far less of Google's daily limit. Use it to check whether a fix helped. A practice retest never counts toward passing, because retrying only the misses until they match would make the AI look better than it is: to pass, run the full test from the start. Its Copy results says "practice retest" at the top and marks each retested claim.

A change to the rating rules can also be checked for free, with no AI: `npm test` replays the rules on the study notes saved from the Dec 13 full run (`tests/fixtures/run3-notes.json`) and from the Dec 13 practice retest (`tests/fixtures/run4-notes.json`), both copied from Copy results, so you can see which ratings a rule change moves before spending any of the daily limit.

Or, on a computer with the code:

```bash
npx tsx scripts/eval-agent.ts
```

It runs both AI steps on the claims you rated by hand, plus tricky claims, and writes `eval-results/DATE.csv`. The pass bar is in docs/ai-double-check.md and at the top of the script. Don't change it after you see results.

## 6. Grow the claim list (free on the free tier; about 2 to 3 cents a claim on the paid tier)

```bash
npx tsx scripts/draft-claims.ts data/claim-ideas.txt --max 10
```

Start with 10. Each claim is summarized from its sources and double-checked by the second AI. Every draft waits at `/review` (web only), in Drafts, for a team member to approve it. Claims MedCheck already has are skipped for free. Next batch: `--from 10 --max 25`. The script prints the real cost.

## 7. Review screen

Open `https://YOUR-SITE/review` signed in as a team member. Tabs: Add claims, Drafts (Approve, Ask for changes, Publish, Reject, and Publish all at the top), Requests (Draft with AI), Reports, Research (PubMed search).

**Add claims** runs a bigger batch now instead of waiting for Monday. Pick 5, 10 or 25. The server picks the topics (people's searches with no claim first, then popular health myths it finds on the trusted sites' myth pages, then `data/claim-ideas.txt`), skipping claims MedCheck already has. Each one is then drafted, double-checked and, if it passes and publishing without a person is on, published as "Summarized by AI". You can stop after the current claim. Every claim counts toward the daily budget (`AI_DAILY_BUDGET_USD`, default $0.50) and stops when it runs out.

How many claims a day for free: each claim takes about 5 requests to the drafting model (gemini-3.1-flash-lite) and 1 to the checking model, plus 1 more when popular claims are looked up. Google's free-tier limits per model are shown at aistudio.google.com/rate-limit; we haven't confirmed the numbers. On the paid tier a claim costs about 2 to 3 cents, so the $0.50 budget allows roughly 15 to 25 claims a day (an estimate).


On each AI draft card, code checks that the one-line summary fits the rating (for example, a summary that says "may", "linked" or "in some people" doesn't fit Strong, and one that says research doesn't support the claim doesn't fit Unclear). A draft whose summary doesn't fit, or whose AI double-check didn't pass, shows a warning, and Approve and Publish stay off until the reviewer writes a reason of at least 20 characters. The reason is saved with their approval. New drafts get the same summary check while drafting and in the double-check. This is a check in the app; the database's own rule is still one approval to publish.

"Publish all" at the top of Drafts publishes only drafts that have at least one approval, no warning and nobody asking for changes. It first lists how many will go out and which are skipped and why. A draft with a warning is always skipped, even with a written reason, so a person publishes it from its own card.

## AI answers on the Fact Check screen

When a search isn't one of MedCheck's claims, a signed-in person can have the AI search PubMed and the trusted health sites for it (one tap on Fact Check; automatic in the Ask chat). Loosely similar claims are not listed, because they answer a different question. While the AI is off, the app says so, and the screenshot checker and the claim form show a note instead of disappearing. The app asks the server (`GET /api/ai-consent`) whether to show AI features, so they stay hidden on a deployment where `AI_ANSWERS_ENABLED` isn't `true` (for example Production, while only Preview has it). It is off until all three are true:
1. `AI_ANSWERS_ENABLED=true` in Vercel.
2. `GEMINI_API_KEY` is set.
3. In Supabase, `review_settings.ai_auto_publish` is true and `accuracy_test_passed_on` has a date (the setting's name is older: it only turns on the AI features, and nothing is published without a team member's approval; see docs/ai-double-check.md).

What happens, in order: sign-in check, blocked-account check, a one-time consent screen that names Google's Gemini (Apple guideline 5.1.2(i)), the dose and emergency filter, a saved-answer check (the same question is never paid for twice: answers are kept 180 days, and a question that failed isn't tried again for 30 days), the per-person and daily-budget limits, the AI summary, the second-AI check. Nothing the AI writes is shown to the person. Every draft goes to the team's Drafts with the checker's reasons, and the person sees that the team is reviewing it. Once a team member approves it, it's published as a claim labeled "Drafted with AI help, checked by the MedCheck team". Questions about a diagnosis, a treatment choice, a medicine, or someone's own symptoms or test results go to Requests instead.

Sources are PubMed studies and pages from the trusted health websites listed in docs/ai-double-check.md.

In the Ask chat, the person first gets an instant answer (`ai-answer` with `quick: true`): links to up to 2 MedlinePlus pages and 3 PubMed studies about the claim, labeled "MedCheck hasn't reviewed this claim yet, so there's no rating". It uses no AI, so it's free and doesn't count toward the daily limits. Each link shows the source's own title only, and a page or study counts only when it names the claim's main words. Both lookups stop after 8 seconds. Dose and emergency questions get the usual safety message instead, and questions about someone's own health get no links and go to the team. The full AI draft then runs in the background, as above, and the "Tell me when it's ready" button follows.

## Draft every idea (one time)

Review → Add claims → "Draft all ideas" researches every idea in `data/claim-ideas.txt` (136 of them), three at a time, with the same steps as above. Every draft waits in Drafts for a team member's approval, marked "Where it came from: idea list". Medical-advice questions go to Requests instead. Ideas MedCheck already has, and ideas the run already tried, are skipped for free, so if you close the page or press Stop, starting again carries on with what's left. An idea that hit an error is tried again next time.

It has its own spending cap, `AI_IDEA_LIST_BUDGET_USD` (default $6, for the whole run), separate from the app's `AI_DAILY_BUDGET_USD`, so it never uses up people's searches. About 2 to 3 cents a claim, so all 136 come to roughly $3 to $4. Each claim takes a few minutes, so keep the page open. To pause it, press Stop; to block it, set `AI_IDEA_LIST_BUDGET_USD=0` and redeploy. Every claim it tries is recorded in `ai_checks` (started_by "idea list").

## The nightly AI job

Every night Vercel runs `/api/cron-draft` 14 times, once an hour from 04:00 to 17:00 UTC (10 PM to 11 AM in Chicago in winter). One run can only do 2 or 3 claims before Vercel's 5-minute limit, so each run carries on where the last one stopped, and 14 runs leave room for 25 claims even when a few runs hit Google's limits. On the Hobby plan Vercel starts each run at any minute in its hour, so two runs can meet; the second one sees the first is still working and stops.

Before each claim the job writes a "started" row. If Vercel cuts a run off in the middle of a claim (a claim that takes longer than 5 minutes), the next run tries it once more; a claim cut off twice is skipped for good ("skipped: cut off by the time limit twice"), so one slow claim can't block every later run, which is what happened on Dec 14.

Don't press "Draft all ideas" in Review on the same day: it uses the same free Gemini allowance, and on Dec 14 it used it all up before the night started.

While the idea list (`data/claim-ideas.txt`) still has ideas MedCheck hasn't drafted, the night drafts up to `AI_CRON_DAILY_IDEAS` (default 25) of them first, the same way "Draft all ideas" does, marked "Where it came from: idea list". It doesn't look for new claims on those nights. It stays under the idea list's own cap, `AI_IDEA_LIST_BUDGET_USD`. Once the list is empty, the nights go back to new claims.

When Google's free daily limit for Gemini is reached, the run stops cleanly and the next night carries on; the ideas it didn't get to stay on the list. The free limit resets at midnight Pacific (2 AM in Chicago in winter), so runs after that use the next day's allowance, which Ask uses too. If Ask starts saying the daily limit is reached, lower `AI_CRON_DAILY_IDEAS` (for example to 15) in Vercel for Production and redeploy.

On the other nights, together they find up to `AI_CRON_DAILY_CLAIMS` (default 25) NEW health claims a night and draft them. Each one goes through the same steps as above and waits in Drafts for a team member's approval, marked "Where it came from: nightly new claims". Medical-advice questions go to Requests instead.

Where new claims come from: first the myth-and-fact pages on the trusted sites (`data/myth-pages.txt`), where Gemini lists the beliefs the page says people hold; then Gemini lists common health beliefs people hear, and is given the claims MedCheck already has so it suggests new ones. Either way it only suggests what to check: each claim is researched from scratch on PubMed and the trusted sites.

Before drafting, code asks PubMed how many reviews, guidelines and trials each new claim has (free, no AI). The best studied are drafted first, and a claim with fewer than 3 is skipped for good ("skipped: not enough studies").

How repeats and junk are kept out, before any money is spent on a claim: a new claim is dropped when it's already a claim, an alias, a draft, an idea on the list or a claim a job already tried, or a close rewording of one (word matching, so a reworded claim with different words can still get through; the team can reject it in Review). It's also dropped when it's about a dose, a diagnosis, a treatment choice, a person's own symptoms or an emergency, when it isn't a real claim, or when it's longer than 120 characters.

It runs only when all of these are true:
1. `AI_CRON_ENABLED=true` and `CRON_SECRET` are set in Vercel for Production. Vercel runs cron jobs on Production only, never on previews.
2. The AI switch is on with a passed safety test recorded (docs/ai-double-check.md).
3. Tonight's ideas or claims aren't done yet, and it stays under its own `AI_CRON_DAILY_BUDGET_USD` (default $1). That cap is separate from the app's `AI_DAILY_BUDGET_USD`, so the job never uses up people's searches.

Every claim it tries, and the small cost of finding them, is recorded in the `ai_checks` table (started_by "nightly new claims"), so it never pays for the same claim twice. A claim that hit an error is tried again another night. About 2 to 3 cents a claim at paid-tier prices, so 25 a night is roughly 50 to 75 cents (free on Google's free tier, within its daily limits).

### Publishing without the team

Off by default. Swara chose on Dec 14 to turn it on for the nightly job (it replaces the Dec 13 rule for these claims only). The team had decided on Dec 13 that a person approves every AI rating, and the database's `auto_publish_ai_draft` is locked for the server. To publish nightly claims without waiting for the team, both must change:
1. In Supabase, run `supabase/migrations/0010_nightly_auto_publish.sql` (one `grant` line).
2. In Vercel for Production: `AI_CRON_AUTO_PUBLISH=true`, then redeploy.

Then a nightly claim is published at once only when it's a general health claim (never treatments, medicines or doses) and it passed the AI double-check the first time (one the AI had to fix waits in Drafts). It shows "Summarized by AI", and 2 reports pause it until someone looks. Everything else still waits in Drafts. To turn it off, set `AI_CRON_AUTO_PUBLISH=false` and redeploy, or `revoke execute on function public.auto_publish_ai_draft(uuid) from service_role;` (takes effect at once).

To pause it at once: Vercel → Project → Settings → Cron Jobs → Disable. To stop it for good, set `AI_CRON_ENABLED=false` and redeploy (a changed variable only applies to a new deployment). Vercel → Project → Cron Jobs shows each run and lets you run it once by hand.

## Volunteers (for example HOSA)

1. A student signs in and opens Account, then "Volunteer: research claims" (or /volunteer), and asks to join with their name and school.
2. A team member approves them in Review, then Volunteers.
3. The volunteer submits a claim: the claim, a rating (the rubric is shown), a one-line answer, a summary, limits, what would change it, and sources (PubMed IDs are checked against PubMed; other links are allowed).
4. It lands in Review, then Drafts, marked "Volunteer draft". The volunteer can't edit, approve or publish it. The database blocks that.
5. Each approved and published claim counts as 30 minutes. Review, then Volunteers, then Hours log shows the totals and downloads a spreadsheet for HOSA.

Open question for the team and HOSA advisor: whether students under 18 need a parent's permission to volunteer, and whether the school needs anything else before you share hours. The app only collects name, school and the account email.

## The other AI features

All of them use Gemini, need `AI_ANSWERS_ENABLED=true`, and count toward the daily budget.

- **Ask (the chat), at /ask and the Ask tab.** Reviewed claims first (free). Otherwise the same AI search as the Fact Check screen: the AI drafts a rating with every check, and the chat says the team is reviewing it. Nothing the AI wrote is shown until a team member approves it. One question at a time, no memory between questions.
- **Screenshot checker, on Fact Check and in the chat.** The picture is shrunk on the device, read by Gemini, and not saved. It only lists the claims it sees; the person picks one, and it's checked like a search. Counts as one of the person's daily AI uses. The iPhone app asks for photo and camera access only when someone taps it.
- **Simpler words and Read in another language, on claim pages.** The server rewrites only text MedCheck already shows; a second Gemini model checks each part means the same, and anything it isn't sure about stays as written. Labeled "Simpler words by AI" or "Translated by AI". Spanish that a team member checked (the `claim_translations` table, `human_checked = true`) is shown first, with no AI. Results are cached by Vercel for 30 days, so each claim is rewritten about once a month at most.
- **Tell me when it's ready.** When an AI search, the chat or Add a claim sends a new claim to the team, the person can tap Tell me when it's ready. The request is kept on that device only (no account, database table, email or phone notification). When the team approves the draft and the claim appears in the claims list, MedCheck shows a note at the top of the app with a See the rating button. The app checks again when it's reopened, and every 10 minutes while open. Claims still waiting are listed on the Saved tab, with Stop waiting. If the team rejects a draft, the claim never appears, so no note shows. Email or phone notifications would need a new database table for requests, plus an email service (for example Resend) or Apple and Google push setup.
- **Related claims** and **Today's myth check** (on the Quiz tab) use no AI and cost nothing.
- **Add a claim** (`/add`, opened from Fact Check) uses no AI, so it works while the AI features are off. A signed-in person gives their name (required, seen only by the team), their school or club (optional), the claim, the rating they'd give it and 1 to 3 links. Links must be on the trusted list (`src/lib/trusted-sites.js`) or a research database. PubMed studies must exist and not be withdrawn. Emergencies, doses, personal details and questions about someone's own health are stopped before anything is saved. One person can add 5 a day, and accounts in the `ai_blocked` table can't add any. Each claim is saved as a draft with origin `request` and waits in **Review > From users**, where a team member reads the sources, writes the answer, picks the rating and approves or rejects it. The same tab lists each sender's approved claims and hours, with the minutes per claim set by the team, and a spreadsheet to download. Deleting an account removes the name and school from its claims (`api/delete-account.js`). It needs no database change: `publish_draft` already refuses a claim with an empty answer or no approval. Code: `api/submit-claim.ts`, `api/_lib/submission.ts`, `src/lib/add-claim.js`, `src/SubmittedClaims.jsx`.

## Vercel's limit of 12 functions

Vercel's free Hobby plan allows at most 12 functions: the files in the `api` folder, `.ts` and `.js` (files in `api/_lib` don't count). MedCheck uses all 12, so a new server feature has to join an existing file (like `api/team-tools.ts`, which holds the Add claims and Accuracy test tools) or the deployment fails.

## Google's limits

Google no longer publishes the free tier's limits; AI Studio shows them for your key. One report (dev.to, September 2026, not confirmed by Google) measured 15 requests a minute and 500 a day for each Flash-Lite model. MedCheck spaces out calls to each model (see `GEMINI_MIN_GAP_MS`) and, when Google still says "too many requests", waits as long as Google asks and tries again, up to 3 times. A daily limit isn't retried: the message says to try again tomorrow. The accuracy test also waits a minute and reruns a claim by itself if it still hits the per-minute limit.

## Which claims the AI answers

The AI answers general claims and common myths, including ones about vitamins, supplements, food, exercise, vaccines and whether a medicine works for a condition in general. These always go to the team instead: a person's own diagnosis, symptoms or test results, choosing, stopping or comparing treatments, medicines for children, doses, and emergencies. Code catches the clearest personal ones first (api/_lib/safety.ts); the AI sorts the rest, and the checker sorts again on its own.

## The AI guide's name and voice

The AI guide is called Sage. The name is in `src/lib/assistant.js`: change it there and the chat,
buttons and the AI's own instructions all follow. Sage talks like a friendly, curious friend, but
the rules stay the same: it only summarizes sources our code found, never searches, never gives a
dose or personal advice, and says when a question isn't a clear health claim (with a suggestion of
how to ask it). The trusted website list is in `src/lib/trusted-sites.js`.
