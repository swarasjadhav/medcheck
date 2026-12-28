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

Instead of a simple "true" or "false," MedCheck shows how strong the evidence is behind a claim, explains it in plain words, and links to the real studies so you can read them yourself. Over 200 claims are checked against published research.

FOUR EVIDENCE RATINGS
• Strong evidence: well-designed studies or reviews support the claim.
• Limited evidence: some support, but small or with caveats.
• Unclear / mixed: too few studies, or they disagree.
• Contradicts claim: the evidence points against it.

WHAT YOU CAN DO
• Feed: swipe through checked claims one at a time, from vitamin C and colds to the five-second rule.
• Fact Check: type or paste a claim in your own words. You get the rating first, then what the studies said and how much research there is. Or browse topics like food, drinks, vitamins and colds.
• Ask Sage: ask about a claim. Checked claims come first; for new ones, Sage shows what the studies said, with no rating, and you can ask our team to check it.
• Evidence X-Ray: see the research behind a rating, or scan research databases for newer studies.
• What's new: newly checked claims, recent studies, and ratings that changed.
• Today's myth check: a new true-or-false myth every day, with a streak.
• Myth or Fact: answer Myth, Fact or Not sure on reviewed claims and see the evidence.
• Your progress: your last 7 days and claims to look at again, kept on your device.
• Add a claim: send in a claim with your rating and sources for our team to check.
• Home screen widget: the claim of the day on your home screen.
• Save, share and listen: save claims, share a link, or hear a claim read aloud.
• Larger text options, and saved claims work offline.

EVERY CLAIM SHOWS
• A short answer and an evidence meter
• Why this rating: the sources for and against, what holds it back, and what would change it
• The real sources: title, journal, authors and year, with Explain this study
• A review record: who checked it, when, and whether AI helped

HONEST ABOUT AI
Some claims were written with AI help from the sources, and their label says so. It also tells you whether our team has checked the claim line by line or it was summarized by AI.

PRIVATE BY DESIGN
No ads. No tracking. No account needed. An optional account syncs your saved claims, and you can delete it anytime in the app.

Built by high school students for the 2026 Congressional App Challenge.

MedCheck is for education only and is not medical advice. Talk to a doctor, nurse or pharmacist about your own health.
```

**Screenshots** (already made from the live app, in `store/`):

| Store | Folder | Size |
| --- | --- | --- |
| App Store, 6.9-inch iPhone | `store/app-store-6.9/` | 1320 × 2868 |
| Google Play, phone | `store/play-phone/` | 1080 × 2160 |
| Google Play icon and feature graphic | `store/play-icon-512.png`, `store/play-feature-graphic-1024x500.png` | |

Upload them in this order: feed, detail, check, ask, quiz, radar. To retake them after the app changes, run `node scripts/store-screenshots.mjs` (it needs the new version live first).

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
| Contact Info → Name (only people who add a claim or volunteer) | Yes | App Functionality |
| User Content → Other User Content (saved claims, added claims with school or club, reports) | Yes | App Functionality |
| Identifiers → User ID (account id) | Yes | App Functionality |

The AI features for users (AI answers, screenshot check, simpler words, translation) are switched off right now, so nothing users type or pick is sent to an AI and photos aren't collected. **If you switch them on later, update this label first:** add User Content → Photos (not linked) and add AI questions to Other User Content.

Not collected: location, health data, contacts, browsing history, purchases, diagnostics, advertising data.

**App Review notes:**

```
MedCheck is an educational app, built by high school students, that rates how strong the published evidence is behind popular health claims. It gives no personal medical advice; every evidence page says so and links its sources.

Native features in this build:
- Home screen widget with the claim of the day (long-press the home screen > Edit > Add Widget > MedCheck).
- Share sheet for claim links, read-aloud with the system voices.
- Saved claims work offline; medcheck:// links from the widget open the right screen.

No account is needed to use the app. To test account features, create one on the Account tab with any email, or use:
  Email: [demo account email]
  Password: [demo password]
Accounts can be deleted in the app: Account > Delete my account.

AI: no AI runs on what users type in this version. Some published claims were written with AI help from their sources. Each is labeled "Drafted with AI help, checked by the MedCheck team" or, if no one on the team has checked it line by line, "Summarized by AI". Users can report any claim with "Report this content".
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
- Shared with third parties: **No** for the purposes of this form (Supabase, Vercel and our email provider process data on our behalf as service providers, which Play doesn't count as sharing).

| Data type | Collected | Optional? | Purpose |
| --- | --- | --- | --- |
| Personal info → Email address | Yes | Optional (only with an account) | Account management, App functionality |
| Personal info → Name (people who add a claim or volunteer) | Yes | Optional | App functionality |
| Personal info → User IDs | Yes | Optional | Account management |
| App activity → Other user-generated content (saved claims, added claims, reports) | Yes | Optional | App functionality |
| App activity → In-app search history | No (searches of checked claims stay on the device) | | |

As with Apple: if the AI features for users are switched on later, add Photos (processed, not stored) and AI questions before that update ships.

Not collected: location, financial info, health and fitness, messages, contacts, app info and performance, device IDs.

**Health apps declaration:** select **Health & fitness / Medical**: "Health education / medical reference" only. Not a medical device, no health data, no clinical decisions.

**AI-generated content:** with the user AI features off, users can't make the app generate anything. Published claims drafted with AI help are reviewed by a person first, and "Report this content" is on every claim. If the AI features are switched on, Play's AI policy applies; the in-app report button already covers what it asks for.

**News app:** No. **Government app:** No. **Financial features:** None.

**Store settings:** Category **Education**. Tags: Education, Health & fitness, Reference. Contact email above. Website: the marketing address.
