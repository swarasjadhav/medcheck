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
| `AI_PREVIEW_ENABLED` | Leave `false` until the accuracy test passes. |

Add them in Vercel → Project → Settings → Environment Variables, and in your terminal when you run scripts.

## 4. Run the tests (free, no keys needed)

```bash
npm install
npm test          # 28 tests: safety gate, rubric, PubMed parsing, drafter, checker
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
