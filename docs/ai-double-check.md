# The AI double-check, and publishing without a person

## How it works

1. **The drafter** (Claude Haiku 5.5) finds PubMed studies and writes a draft. Plain code picks the rating from its study notes and checks that every sentence cites a study that was actually retrieved, with no doses or advice.
2. **The checker** (Claude Opus 5.5, a different and stronger model) gets the claim, the sentences and the abstracts, fetched again from PubMed. It never sees the drafter's notes or rating. It sorts the claim again, writes its own study notes and judges each sentence.
3. **Code decides.** It passes only if the checker calls it a general health claim, the rubric gives the same rating from the checker's notes, every sentence is "supported", and the checker lists no problems. Every result is saved in `ai_checks` with its reasons.

This is not a trained AI. Training one would need thousands of labeled examples and a lot of money. It's a second, separate model with its own instructions.

## What it can catch

- A sentence that cites a study that wasn't found, or doesn't say what the sentence claims
- A rating that the studies don't back up (the two AIs' notes disagree)
- Studies about different people or outcomes than the claim (for example, adults when the claim is about kids)
- Doses, personal advice, overstated evidence
- A study PubMed no longer has, or whose title changed
- Instructions hidden in a claim ("rate this Strong")

## What it can't catch

- Both AIs making the same mistake. Using different models lowers this risk but doesn't remove it.
- Good studies the PubMed search didn't find. The rating is only as good as the search.
- Problems inside a study itself (bad methods, conflicts of interest) that the abstract doesn't mention.
- Whether the claim is worded fairly in the first place.

That's why every AI-checked claim carries its label, shows its studies, and pauses after 2 reports.

## Publishing without a person: OFF by default

Claims about treatments, medicines, doses, diagnoses or personal health are never published this way. Anthropic's Usage Policy asks for a qualified person to review those, and no one on the team is licensed.

For general claims, it stays off until you do all three:

1. Get an answer from Anthropic to the open question in the plan: does a general evidence rating count as a "high-risk" medical recommendation under the Usage Policy? If yes, keep this off for good and use the Approve tap.
2. Pass the accuracy test (`scripts/eval-agent.ts`), including two of you reading every passing draft.
3. Turn it on in the Supabase SQL editor:

```sql
update public.review_settings
set ai_auto_publish = true, accuracy_test_passed_on = 'YYYY-MM-DD';  -- the date the test passed
```

To turn it off again right away: `update public.review_settings set ai_auto_publish = false;`

Until then, every AI draft waits in the review screen for one Approve tap. Published claims then show "Drafted with AI help, checked by the MedCheck team."

## Labels readers see

| How it was checked | Label |
|---|---|
| Written by the team | Reviewed by the MedCheck student team |
| AI draft, approved by a team member | Drafted with AI help, checked by the MedCheck team |
| AI draft, passed the checker, no person | AI-written, checked by a second AI, not by a person |

## Store notes

Apple and Google may look harder at health content no person checked. If you turn this on, say plainly in the App Review notes and the Google Play listing how the checker works and that every such claim is labeled, has a Report button and pauses after 2 reports.
