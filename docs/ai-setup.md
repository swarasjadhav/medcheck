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
| `ANTHROPIC_API_KEY` | console.anthropic.com. The account holder must be 18+, so a parent or teacher owns it. Set a monthly spend limit there. |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys |
| `AI_DAILY_BUDGET_USD` | Your choice. Start with 1. |
| `AI_ANSWERS_ENABLED` | Leave `false` until the accuracy test passes. See "AI answers" below. |
| `AI_DAILY_LIMIT_PER_USER` | AI answers per person per day. Start with 3. |

Add them in Vercel → Project → Settings → Environment Variables, and in your terminal when you run scripts.

## 4. Run the tests (free, no keys needed)

```bash
npm install
npm test          # 43 tests: safety gate, rubric, PubMed, drafter, checker, AI answers, volunteer forms
npm run typecheck
npm run build
```

## 5. The accuracy test (costs money, on your Anthropic account)

```bash
npx tsx scripts/eval-agent.ts
```

It runs both AIs on the 20 claims you rated by hand, plus tricky claims, and writes `eval-results/DATE.csv`. The pass bar is written at the top of the script. Don't change it after you see results. Then two of you read every passing draft and agree each summary matches its studies.

## 6. Grow the claim list (costs money)

```bash
npx tsx scripts/draft-claims.ts data/claim-ideas.txt --max 10
```

Start with 10. Each claim is drafted, double-checked by the second AI, and saved in the review screen at `/review` (web only). Next batch: `--from 10 --max 25`. The script prints the real cost.

## 7. Review screen

Open `https://YOUR-SITE/review` signed in as a team member. Tabs: Drafts (Approve, Ask for changes, Publish, Reject), Requests (Draft with AI), Reports, Research (PubMed search).

## AI answers on the Fact Check screen

When a search matches no reviewed claim, a signed-in person can ask the AI. It is off until all three are true:
1. `AI_ANSWERS_ENABLED=true` in Vercel.
2. `ANTHROPIC_API_KEY` is set.
3. In Supabase, `review_settings.ai_auto_publish` is true and `accuracy_test_passed_on` has a date (the same switch as publishing without a person; see docs/ai-double-check.md).

What happens, in order: sign-in check, blocked-account check, a one-time consent screen that names Anthropic's Claude (Apple guideline 5.1.2(i)), the dose and emergency filter, a 30-day cache, the per-person and daily-budget limits, the drafter, the second-AI checker, then the answer is saved as a draft in Review. Only answers that pass every check and are about a general health claim are shown, always labeled "AI answer, checked by a second AI, not by a person", with their PubMed sources and a Report button. Treatment and medicine questions, and anything that fails a check, go to the team's Requests instead. A search can never publish a claim.

Sources come from PubMed only, because every study there has a stable ID the code can check against the real record. Other sites can't be checked that way yet.

## Volunteers (for example HOSA)

1. A student signs in and opens Account, then "Volunteer: research claims" (or /volunteer), and asks to join with their name and school.
2. A team member approves them in Review, then Volunteers.
3. The volunteer submits a claim: the claim, a rating (the rubric is shown), a one-line answer, a summary, limits, what would change it, and sources (PubMed IDs are checked against PubMed; other links are allowed).
4. It lands in Review, then Drafts, marked "Volunteer draft". The volunteer can't edit, approve or publish it. The database blocks that.
5. Each approved and published claim counts as 30 minutes. Review, then Volunteers, then Hours log shows the totals and downloads a spreadsheet for HOSA.

Open question for the team and HOSA advisor: whether students under 18 need a parent's permission to volunteer, and whether the school needs anything else before you share hours. The app only collects name, school and the account email.
