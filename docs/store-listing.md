# Store listing text and answers

Copy and paste these into App Store Connect and Google Play Console. Replace `medcheckapp.com` with the real domain (until then use `medcheck-steel.vercel.app`). Re-check the privacy answers whenever `website/privacy.html` changes.

Links the stores ask for:

| What | Address |
| --- | --- |
| Privacy policy | `https://medcheckapp.com/site/privacy.html` |
| Terms of use | `https://medcheckapp.com/site/terms.html` |
| Support / help | `https://medcheckapp.com/site/support.html` |
| Delete account (Play) | `https://medcheckapp.com/site/delete-account.html` |
| Marketing / website | `https://medcheckapp.com/site/` |
| Contact email | `medcheck.contact@gmail.com` |

---

## Shared text

**App name (30 max):** `MedCheck: Health Fact Check`

**Apple subtitle (30 max):** `See the evidence behind claims`

**Play short description (80 max):**
`Check health claims from social media and see how strong the evidence really is.`

**Apple promotional text (170 max):**
`Saw a health claim online? MedCheck shows how strong the evidence is, in plain words, with links to the real studies. Try today's myth check.`

**Apple keywords (100 max, commas, no spaces):**
`health,fact check,myth,evidence,science,study,misinformation,nutrition,wellness,teens,claims,quiz`

**Full description (both stores, 4000 max):**

```
Health claims spread fast on social media. MedCheck helps you check them.

Instead of a simple "true" or "false," MedCheck shows how strong the evidence is behind a claim, explains it in plain words, and links to the real studies so you can read them yourself.

FOUR EVIDENCE RATINGS
• Strong evidence: well-designed studies or reviews support the claim.
• Limited evidence: some support, but small or with caveats.
• Unclear / mixed: too few studies, or they disagree.
• Contradicts claim: the evidence points against it.

WHAT YOU CAN DO
• Feed: swipe through checked claims, from vitamin C and colds to sugar and hyperactivity.
• Fact Check: type a claim you heard in your own words and find the closest checked claim.
• Check a screenshot: add a screenshot of a post and MedCheck finds the claim in it.
• Ask: a friendly chat that answers health questions with trusted links.
• Today's myth check: a new myth every day, with a streak.
• Quiz: guess how strong the evidence is and learn why.
• Home screen widget: the claim of the day, right on your home screen.
• Save, share and listen: save claims, share a link, or hear a claim read aloud.
• Simpler words and 8 more languages.
• Larger text options, and saved claims work offline.

EVERY CLAIM SHOWS
• A one-line answer and an evidence meter
• What the studies can't tell us
• What new research would change the rating
• The real sources: title, journal and year

HONEST ABOUT AI
Some summaries are drafted by AI from the sources and approved by a person before they're published. They're always labeled. MedCheck asks before sending anything you type to an AI.

PRIVATE BY DESIGN
No ads. No tracking. No account needed. An optional account syncs your saved claims, and you can delete it anytime in the app.

Built by high school students for the 2026 Congressional App Challenge.

MedCheck is for education only and is not medical advice. Talk to a doctor, nurse or pharmacist about your own health.
```

---

## App Store Connect

**Category:** Primary **Education**, secondary **Health & Fitness**. (Education avoids the extra scrutiny Apple gives medical apps, and fits what MedCheck is.)

**Copyright:** `2026 MedCheck team`

**Age rating questionnaire** (answer honestly; expected result **13+**):

| Question | Answer |
| --- | --- |
| Violence, sexual content, profanity, horror, alcohol/tobacco/drugs, gambling, contests | None |
| Medical or treatment information | Infrequent/Mild (it explains evidence about health claims, gives no treatment advice) |
| Health or wellness topics | Yes |
| User-generated content | Yes (claims people suggest are reviewed by the team before anything is published; "Report this content" exists) |
| Messaging and chat | No (the Ask chat is with the app, not with other people) |
| Advertising | No |
| Unrestricted web access | No (links open the specific source page) |
| Parental controls / age assurance | No |

If the result is lower than 13+, use the override to set **13+**, since accounts are 13+ in the privacy policy.

**App Privacy ("nutrition label"):** Data used to track you: **No**. Data collected:

| Data type | Linked to the user? | Purpose |
| --- | --- | --- |
| Contact Info → Email Address | Yes | App Functionality (account sign-in) |
| Contact Info → Name (volunteers only) | Yes | App Functionality |
| User Content → Other User Content (saved claims, suggested claims, reports, AI questions) | Yes | App Functionality |
| User Content → Photos (screenshot check, sent to Gemini, not kept) | No | App Functionality |
| Identifiers → User ID (account id) | Yes | App Functionality |

Not collected: location, health data, contacts, browsing history, purchases, diagnostics, advertising data.

**App Review notes:**

```
MedCheck is an educational app, built by high school students, that rates how strong the published evidence is behind popular health claims. It gives no personal medical advice; every evidence page says so and links its sources.

Native features in this build:
- Home screen widget with the claim of the day (long-press the home screen > Edit > Add Widget > MedCheck).
- Share sheet for claim links, photo picker for "Check a screenshot", read-aloud with system voices.
- Saved claims work offline; medcheck:// links from the widget open the right screen.

No account is needed to use the app. To test account features, create one on the Account tab with any email, or use:
  Email: [demo account email]
  Password: [demo password]
Accounts can be deleted in the app: Account > Delete my account.

AI: optional AI features (Ask, AI search, screenshot check) use Google Gemini. The app asks for permission before sending anything, and AI summaries are labeled. Users can report content with "Report this content".
```

Make a real demo account in Supabase and fill it in before submitting.

---

## Google Play Console → App content

**Privacy policy:** the privacy address above.

**Ads:** No, the app doesn't contain ads.

**App access:** All functionality is available without special access. (Accounts are optional and free; add the demo account anyway under "Add instructions" to be safe.)

**Content rating (IARC questionnaire):** Category **Reference, News, or Educational**. No violence, sexual content, language, controlled substances, gambling. Users can interact or exchange content: **No** (suggested claims are reviewed before publishing; nobody messages other users). Shares location: No. Digital purchases: No. Expected: **Everyone / PEGI 3** or **Teen**; either is fine.

**Target audience and content:** Age groups **13–15, 16–17, 18 and over**. Do **not** tick under 13 (that brings in the Families policy and COPPA rules). Appeals to children: No.

**Data safety:**

- Does the app collect or share any of the required user data types? **Yes**
- Is all collected data encrypted in transit? **Yes**
- Can users ask for their data to be deleted? **Yes** (in-app, plus the delete-account page)
- Shared with third parties: **No** for the purposes of this form (Google Gemini, Supabase and Vercel process data on our behalf as service providers, which Play doesn't count as sharing).

| Data type | Collected | Optional? | Purpose |
| --- | --- | --- | --- |
| Personal info → Email address | Yes | Optional (only with an account) | Account management, App functionality |
| Personal info → Name (volunteers) | Yes | Optional | App functionality |
| Personal info → User IDs | Yes | Optional | Account management |
| Photos and videos → Photos (screenshot check) | Yes, processed only, not stored | Optional | App functionality |
| App activity → Other user-generated content (saved claims, suggested claims, reports, AI questions) | Yes | Optional | App functionality |
| App activity → In-app search history | No (searches of checked claims stay on the device; AI questions are counted above) | | |

Not collected: location, financial info, health and fitness, messages, contacts, app info and performance, device IDs.

**Health apps declaration:** select **Health & fitness / Medical**: "Health education / medical reference" only. Not a medical device, no health data, no clinical decisions.

**AI-generated content:** the app generates content with AI and lets users report offensive or wrong AI content in the app ("Report this content"), which is what Play's AI policy asks for.

**News app:** No. **Government app:** No. **Financial features:** None.

**Store settings:** Category **Education**. Tags: Education, Health & fitness, Reference. Contact email above. Website: the marketing address.
