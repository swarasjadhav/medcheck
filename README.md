# MedCheck

**MedCheck helps people check whether a health claim is actually backed by evidence.**

A short-form, swipe-through app for teens and adults who see health claims on social media. Instead of a simple "true" or "false," MedCheck shows *how strong* the evidence is and links every claim to the real studies behind it.

Built for the 2026 Congressional App Challenge, Texas's 21st District.

- **Team:** Swara Jadhav, Revanth Movva, Sragvi Madishetty (Ronald Reagan High School)
- **Demo video:** https://www.youtube.com/watch?v=zVCDjAjTWhs
- **Live app:** https://medcheck-steel.vercel.app

## Why we built it

Nowadays, health information spreads faster than ever online, but the evidence behind it often gets lost. A confident-looking video or post can reach thousands of people without showing where the claim came from, and many existing fact-checking tools reduce complicated scientific questions to a simple “true” or “false.”

We were inspired by how often we saw health claims online that sounded convincing but were difficult to verify without digging through dense research papers ourselves. We wanted to make that process easier for everyone by creating a tool that does more than label a claim. It shows how strong the evidence is, where it comes from, and why the conclusion may change as new research emerges. Our goal is to give people the tools to make informed health decisions based on evidence, not on how convincing or popular a claim is online.

## What the app does

- **Feed:** one claim at a time, with a short answer and an evidence meter. Claims our team has reviewed come first, and the topics you pick (in the welcome tour, the Feed or Account) come before the rest.
- **Evidence page:** the rating, a short answer, **Why this rating?** (which sources point which way, whether they agree, what holds it back, what would change it), a plain-language explanation with source numbers, the real sources (authors, journal, date, kind of study, link), and a review record. When we have no notes on which way each source points, the page says so.
- **Explain this study:** five ways to read a PubMed study a claim cites: like you're 13, scientific, its limits, what it means, and next to another study. Built by code from the paper's PubMed record, with the authors' own words as short quotes. No AI.
- **Review status:** every claim says Under review (an AI summarized it, nobody has checked it yet) or Team reviewed, plus Updated when its rating has changed. AI writing is never published without a person approving it.
- **Research search:** for a claim MedCheck hasn't reviewed, tap Search the research. Code (no AI, no account) searches PubMed, Europe PMC, ClinicalTrials.gov and MedlinePlus, removes repeats, screens the records and lists the closest ones. **Search Transparency** shows every database, search and count, and why papers were left out. If a database doesn't answer, the app says the search is incomplete instead of saying nothing was found. See `docs/research-engine.md`.
- **Verdict and confidence:** new ratings say what the evidence shows (Supported to Contradicted, or Insufficient Evidence) apart from how sure we can be (High to Very Low), with the reasons. Rules in code work both out from notes on each study; a person approves them.
- **Kept up to date:** a nightly job checks published claims for new studies and retracted papers and tells the team. It never changes a rating by itself.
- **Sage, the AI guide:** the Ask chat's friendly guide (name set in `src/lib/assistant.js`). Sage explains the research in plain words like a friend would, never searches or makes up sources, and nudges people to ask a clear health claim when their question is a single word, a topic or not about health, with an example of how to ask.
- **Fact Check:** search all 20 reviewed topics, even when people word a claim differently ("does wet hair give you a cold?"). If a claim has not been reviewed, the app says so instead of guessing, shows the closest claims, gives four questions for checking it yourself, and links to a PubMed search.
- **Add a claim:** signed-in people can send a claim with their name, their own rating and links to credible sources. The team checks the sources and writes the answer before anything is published. No AI is used.
- **Myth or Fact:** six random claims to call a myth, a fact or "not sure", and one a day as today's myth check. Only team-reviewed claims are used, and "not sure" never lowers your score. After each answer you see the evidence rating and links to the articles. Questions don't repeat until you've seen nearly all of them, and claims with no fair true or false answer (such as "Unclear") are left out.
- **Shareable links:** every claim has its own address (like `/claim/vitamin-c-colds`) and a Share button, and links show a preview in messages and social apps.
- **Saved claims:** tap Save on any claim. Saves stay on the device, or sync to an optional account.
- **Progress:** days in a row, a summary of your last 7 days, claims to look at again, and how much of each topic you've read. It stays on the device.
- **Account (optional):** email and password sign-in, password reset, and in-app account deletion.
- **How we rate evidence:** a page explaining the four ratings and how claims are reviewed.
- **Dark mode:** a switch on the Account screen that turns the light parts of the app dark. Off by default, saved on the device.
- **Text size:** a setting on the Account screen for larger text, plus stronger color contrast and bigger tap targets.
- **Home screen widget:** the claim of the day and a Search button, for iPhone and Android (built, not yet tested on a phone; see `docs/widget.md`).
- **Works offline** on the website, and is built to be wrapped as iPhone and Android apps with Capacitor.
- **Safety caution:** topics with a possible safety concern, such as mouth taping, show a warning.
- **Education only:** every evidence page says MedCheck is not medical advice.

### The four evidence ratings

| Rating | Bars | What it means |
| --- | --- | --- |
| Strong evidence | 4 | Well-designed studies or reviews support the claim. |
| Limited evidence | 3 | There is some support, but it is modest or comes with caveats. |
| Unclear / mixed | 2 | The studies are too few, too small, or disagree. |
| Contradicts claim | 1 | The evidence points against the claim. |

## Built with

- JavaScript
- [React](https://react.dev) 18 and [Vite](https://vitejs.dev) 5
- [lucide-react](https://lucide.dev) for icons
- Google Fonts: Source Serif 4 and Inter
- [Supabase](https://supabase.com) for optional accounts and saved claims
- [Vercel](https://vercel.com) for hosting and one server function (`api/delete-account.js`)

These are open-source tools (React and Vite are MIT licensed, lucide-react is ISC, supabase-js is MIT, and both fonts use the SIL Open Font License). All claim content lives in one file, `src/topics-data.js`. The only personal data MedCheck stores is an account's email address, the claims it saved, and the claims it added with the sender's name and school; see the privacy policy in `website/privacy.html`.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the Supabase values (optional)
npm run dev
```

Without the Supabase values the app still runs: sign-in is hidden and saved claims stay on the device. Setup steps for Supabase, the website and the app stores are in our [build and launch guide](docs/launch.md).

Then open the address it prints, usually http://localhost:5173.

To make a production build: `npm run build`.

## Build the phone apps

The iPhone and Android apps use [Capacitor](https://capacitorjs.com), which puts the same app inside a real phone app. The `android/` and `ios/` folders are the native projects.

- App ID: `io.github.swarasjadhav.medcheck`. It can't change after the first upload to a store.
- Store version: 1.0.0 (build 1). Raise `versionCode` in `android/app/build.gradle` and the build number in Xcode for every upload.

```bash
npm install
npm run app:sync      # build the app and copy it into both phone projects
npm run app:android   # open Android Studio (any computer)
npm run app:ios       # open Xcode (Mac with Xcode 26 or newer)
```

Run `npm run app:sync` after every change, before building a new release. The home screen widget needs one extra setup step in Xcode: see `docs/widget.md`. If you change the icon or splash screens in `assets/`, run `npm run app:icons` first. Signing, testing and store upload are in our [build and launch guide](docs/launch.md). Signing keys (`.jks`) must never be committed.

## How the code is organized

```
src/
  App.jsx               App shell: header, tab bar, moving between screens
  screens/              One file per screen: Feed, Fact Check, Claim, Myth or Fact (Quiz),
                        Saved, Account, How we rate evidence
  ui.jsx                Shared pieces: evidence meter, Save and Share buttons, colors
  topics-data.js        All 20 topics, ratings, search phrases and sources
  evidence-levels.js    The four ratings: labels, colors, definitions
  routes.js             Web addresses for each screen and claim
  config.js             Settings read from .env.local / Vercel
  lib/                  Accounts (useAuth), saved claims, search, Supabase client
  main.jsx, index.css   Entry point and base styles
api/delete-account.js   Server function that deletes an account (needs the Supabase secret key)
api/_lib/               PubMed search, safety gate, rating rubric, AI drafter and AI checker
api/ai-answer.ts        AI answer for a search with no reviewed claim (off unless switched on, see docs/ai-setup.md)
api/ai-consent.ts       Records that someone agreed to send their search to the AI
api/check-sources.ts    Everyone: direct article search for a claim (no AI). Volunteers and team: checks PubMed IDs
api/submit-claim.ts     Add a claim: checks someone's claim and sources and sends them to the team (no AI)
api/team-draft.ts       Team only: draft and double-check a claim with AI
api/team-search.ts      Team only: search PubMed
api/cron-draft.ts       The nightly AI job that finds new health claims and drafts them for review (off unless switched on, see docs/ai-setup.md)
api/claim-of-the-day.ts The claim for the home screen widget
supabase/schema.sql     Database table and security rules, run once in Supabase
supabase/migrations/    Claims, review, AI, translation and volunteer tables (see docs/ai-setup.md)
supabase/tests/         Access-rule tests you can run on a local Postgres
scripts/                Link-preview pages, copying claims to Supabase, drafting new claims, the AI accuracy test
data/claim-ideas.txt    Claims to draft next (no ratings; the AI and PubMed fill those in)
tests/                  Unit tests (npm test). No network calls, no AI calls.
docs/                   Setup steps and how the AI double-check works
public/                 App icons, manifest, offline service worker
website/                The MedCheck website: home, privacy, terms, support, delete account
```

Every topic is one object in `src/topics-data.js`:

```js
{
  id: "vitamin-c-colds",
  claim: "Vitamin C prevents the common cold",
  verdict: "limited",        // strong | limited | unclear | contradicts
  short: "...",              // one-line answer shown on the Feed card
  explanation: "...",        // plain-language explanation
  limitations: "...",        // what the evidence can't tell us
  wouldChange: "...",        // what new evidence would change the conclusion
  caution: "...",            // optional safety note
  sources: [{ title, publisher, year, url }]
}
```

Each topic can also have `aliases` (other ways people search for it), `reviewedOn` (the date of its last full review) and a `type` on each source (such as "Meta-analysis"). The Feed, Fact Check, Quiz and Saved screens all read from this one file, so adding a topic means adding one object. `EVIDENCE_LEVELS` in `src/evidence-levels.js` turns each `verdict` into a label, a color, and a number of bars. The build checks every topic's `id` and `verdict` and stops if one is missing or repeated.

## How we use AI (full disclosure)

**What our team did:** we chose the topic and the features, chose the 20 claims and their sources, checked the explanations and ratings against those sources, ran and tested the app, and made the demo video.

**What AI (Claude, an AI assistant from Anthropic) helped with:**

- Turning the studies into plain-language explanations. Our team did not write every explanation by hand; AI helped draft them from the sources, and we check each one against its source. Every explanation links to the study it comes from.
- Drafting the short "Limitations" and "What would change this conclusion" notes on each topic. We check each note against its source.
- Planning the app, such as the React components, styling, and bug fixes. We run it, test it, and can explain how it works.
- Making the app icon artwork.
- Building a verification script that uses the PubMed API and Claude to ask whether a source supports an explanation. We built it but have **not** run it on our final topics, so all of our checking was done by hand.
- Writing version 2 code (shareable links, accounts, saved claims, search, the new quiz and the website) in pull requests that our team reviewed and tested before merging.

**AI summaries (built, switched off until our accuracy test passes):** the code in `api/` adds an AI that summarizes new claims only from credible sources (PubMed studies, and pages from MedlinePlus, the CDC, NIH, WHO, FDA, Mayo Clinic, Cleveland Clinic, the NHS and Cochrane), and a second AI that checks every sentence against those sources. Every AI draft waits for a person on our team to approve it before anyone sees it. Approved claims are labeled "Drafted with AI help, checked by the MedCheck team", with their sources and a Report button, and pause after two reports. Claims about diagnoses, treatment choices, medicines, doses, or a person's own symptoms or test results are never drafted by the AI; they go to the team. A nightly job finds and drafts new claims for the team the same way, and a Review button drafts the whole idea list. See `docs/ai-double-check.md`. Update this section when it goes live.

## Medical disclaimer

For education only. MedCheck is not medical advice. Talk to a doctor or pharmacist about your own health. Ratings reflect the sources linked on each topic's evidence page and may change as new research appears.

## Version 2.0

- Short video explainers for each topic
- More topics, chosen by the people who use the app
