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

Then add each team member (they sign up in the app first; find their id in Authentication → Users):

```sql
insert into public.team_members (user_id, role) values ('THEIR-USER-ID', 'admin');
```

To test the access rules on your laptop with Postgres installed:
`PSQL="psql -h localhost" supabase/tests/run.sh` (it makes and deletes its own test database).

## 2. Copy the 20 claims into the database

```bash
export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
export SUPABASE_SECRET_KEY=sb_secret_...
npx tsx scripts/migrate-claims.ts
```

The app keeps the built-in 20 as a backup, so it still works offline or if Supabase is down.

## 3. Keys (never commit these, never put them in a VITE_ variable)

| Setting | Where it comes from |
|---|---|
| `NCBI_API_KEY`, `NCBI_EMAIL` | NCBI account → API Key Management |
| `GEMINI_API_KEY` | Google AI Studio, see "Getting the Gemini key" below. A parent or teacher owns the account. Server only. |
| `GEMINI_MODEL` | Optional. Leave empty for `gemini-2.5-flash-lite`, the cheapest. |
| `GEMINI_CHECKER_MODEL` | Optional. Leave empty for `gemini-3.5-flash-lite`. See docs/ai-double-check.md. |
| `GEMINI_SITE_SEARCH` | Optional. `off` (default) uses PubMed and MedlinePlus only. `on` adds a Google search limited to the trusted sites. Read "Google search of trusted sites" below first. |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys |
| `AI_DAILY_BUDGET_USD` | Your choice. Default 0.5 (at most about $15 a month). |
| `AI_ANSWERS_ENABLED` | Leave `false` until the accuracy test passes. Turns on every AI feature (answers, chat, screenshots, simpler words, translation). |
| `AI_DAILY_LIMIT_PER_USER` | AI answers and screenshot checks per person per day. Start with 3. |
| `AI_CRON_ENABLED` | Leave `false` until the accuracy test passes. See "The weekly AI job" below. |
| `AI_CRON_WEEKLY_BUDGET_USD` | Default 0.25 a week. |
| `AI_CRON_BATCH` | Claims per weekly run. Default 3. |
| `CRON_SECRET` | A long random password you make up, for example from `openssl rand -hex 32`. |

Add them in Vercel → Project → Settings → Environment Variables, and in your terminal when you run scripts.
If you used MedCheck with Anthropic before, delete `ANTHROPIC_API_KEY`, `AI_CHECKER_MODEL` and `AI_WEB_SEARCH`; nothing reads them now.

### Getting the Gemini key

1. A parent or teacher signs in at aistudio.google.com with their Google account.
2. Click **Get API key**, then **Create API key**, and copy it.
3. In Vercel → Project → Settings → Environment Variables, add `GEMINI_API_KEY` with that value, for Production and Preview. Mark it Sensitive.
4. Never put it in the app, a `VITE_` variable or the repo.

Free tier or paid: on Google's free tier there's no bill, but there are daily limits (Google AI Studio shows them on its rate-limit page), and Google may use what's sent to improve its products. The app tells people this before anything is sent. If you outgrow it, turning on billing for the key's Google Cloud project moves it to the paid tier, where Google doesn't use the data that way. Set a budget alert in Google Cloud if you do.

### Google search of trusted sites (optional)

With `GEMINI_SITE_SEARCH=on`, Gemini searches Google for pages on CDC, NIH, WHO, FDA, Mayo Clinic, Cleveland Clinic, NHS and Cochrane. Code throws away any result not on that list, opens each page itself, and copies the quotes from the page, so the AI's own words never become a source. Google's pricing page (checked Dec 12, 2026) lists 500 searches a day free on the free tier for Gemini 2.5 Flash-Lite, and 1,500 a day free on the paid tier, then $35 per 1,000. Google has extra terms for search results (for example about showing its search suggestions and storing results). A parent should read the Gemini API terms before turning this on. It's off by default.

## 4. Run the tests (free, no keys needed)

```bash
npm install
npm test          # 102 tests: safety gate, rubric, PubMed, trusted websites, Gemini, drafter, checker, AI answers, screenshots, simpler words, translation, myth quiz, weekly job, volunteer forms, widget, no em dashes
npm run typecheck
npm run build
```

## 5. The accuracy test (free on Google's free tier, within its daily limits)

```bash
npx tsx scripts/eval-agent.ts
```

It runs both AI steps on the claims you rated by hand, plus tricky claims, and writes `eval-results/DATE.csv`. The pass bar is in docs/ai-double-check.md and at the top of the script. Don't change it after you see results.

## 6. Grow the claim list (free on the free tier; about 1 cent a claim on the paid tier)

```bash
npx tsx scripts/draft-claims.ts data/claim-ideas.txt --max 10
```

Start with 10. Each claim is summarized from its sources and double-checked by the second AI. If publishing without a person is on, claims that pass are published as "Summarized by AI"; the rest are held as drafts at `/review` (web only). Claims MedCheck already has are skipped for free. Next batch: `--from 10 --max 25`. The script prints the real cost.

## 7. Review screen

Open `https://YOUR-SITE/review` signed in as a team member. Tabs: Drafts (Approve, Ask for changes, Publish, Reject), Requests (Draft with AI), Reports, Research (PubMed search).

## AI answers on the Fact Check screen

When a search matches no reviewed claim, a signed-in person can ask the AI. It is off until all three are true:
1. `AI_ANSWERS_ENABLED=true` in Vercel.
2. `GEMINI_API_KEY` is set.
3. In Supabase, `review_settings.ai_auto_publish` is true and `accuracy_test_passed_on` has a date (the same switch as publishing without a person; see docs/ai-double-check.md).

What happens, in order: sign-in check, blocked-account check, a one-time consent screen that names Google's Gemini (Apple guideline 5.1.2(i)), the dose and emergency filter, a saved-answer check (the same question is never paid for twice: answers are kept 180 days, and a question that failed isn't tried again for 30 days), the per-person and daily-budget limits, the AI summary, the second-AI check. Only answers that pass every check and are about a general health claim are shown, labeled "Summarized by AI", with their sources and a Report button, and published as a claim (the database checks every rule again). Questions about a diagnosis, a treatment choice, a medicine, or someone's own symptoms or test results, and anything that fails a check, go to Requests instead.

Sources are PubMed studies and pages from the trusted health websites listed in docs/ai-double-check.md.

## The weekly AI job

Every Monday at 14:00 UTC (8 AM in Chicago in winter), Vercel runs `/api/cron-draft`. It picks topics in this order: searches people made that had no claim (Requests, oldest first), then `data/claim-ideas.txt`. It skips anything MedCheck already has, before spending anything. Each claim goes through the same steps as above and is published as "Summarized by AI" only if it passes.

It runs only when all of these are true:
1. `AI_CRON_ENABLED=true` and `CRON_SECRET` are set in Vercel.
2. Publishing without a person is on with a passed accuracy test recorded (docs/ai-double-check.md).
3. This week's run hasn't happened yet, and it stays under `AI_CRON_WEEKLY_BUDGET_USD` (default $0.25) and the app's daily budget.

To switch it off, set `AI_CRON_ENABLED=false` in Vercel. Vercel's free Hobby plan allows cron jobs that run once a day or less, so a weekly job fits. Vercel → Project → Cron Jobs shows each run and lets you run it once by hand.

## Volunteers (for example HOSA)

1. A student signs in and opens Account, then "Volunteer: research claims" (or /volunteer), and asks to join with their name and school.
2. A team member approves them in Review, then Volunteers.
3. The volunteer submits a claim: the claim, a rating (the rubric is shown), a one-line answer, a summary, limits, what would change it, and sources (PubMed IDs are checked against PubMed; other links are allowed).
4. It lands in Review, then Drafts, marked "Volunteer draft". The volunteer can't edit, approve or publish it. The database blocks that.
5. Each approved and published claim counts as 30 minutes. Review, then Volunteers, then Hours log shows the totals and downloads a spreadsheet for HOSA.

Open question for the team and HOSA advisor: whether students under 18 need a parent's permission to volunteer, and whether the school needs anything else before you share hours. The app only collects name, school and the account email.

## The other AI features

All of them use Gemini, need `AI_ANSWERS_ENABLED=true`, and count toward the daily budget.

- **Ask (the chat), at /ask and the Ask tab.** Reviewed claims first (free). Otherwise the same AI answer as the Fact Check screen, with every check, every source linked, and "Summarized by AI". If the sources don't give a checked answer, it says so and sends the question to the team. One question at a time, no memory between questions.
- **Screenshot checker, on Fact Check and in the chat.** The picture is shrunk on the device, read by Gemini, and not saved. It only lists the claims it sees; the person picks one, and it's checked like a search. Counts as one of the person's daily AI uses. The iPhone app asks for photo and camera access only when someone taps it.
- **Simpler words and Read in another language, on claim pages and AI answers.** The server rewrites only text MedCheck already shows; a second Gemini model checks each part means the same, and anything it isn't sure about stays as written. Labeled "Simpler words by AI" or "Translated by AI". Spanish that a team member checked (the `claim_translations` table, `human_checked = true`) is shown first, with no AI. Results are cached by Vercel for 30 days, so each claim is rewritten about once a month at most.
- **Related claims** and **Today's myth check** (on the Quiz tab) use no AI and cost nothing.
