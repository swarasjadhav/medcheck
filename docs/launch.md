# Launch guide: your own domain, the App Store and Google Play

This is the "build and launch guide" the main README points to. It covers three things in order:

1. Buy a domain and put MedCheck on it (about 1 hour, plus up to a day for DNS).
2. Publish on Google Play (start early: new accounts need a 14-day closed test first).
3. Publish on the App Store (needs a Mac with Xcode).

Store text, age ratings and privacy answers to copy and paste are in [`store-listing.md`](store-listing.md).

> **Who has to own the accounts.** Apple and Google both require the account holder to be 18 or older.
> Apple's terms let a parent or legal guardian enroll and let a 13 to 17 year old use the account under
> their supervision. Google Play requires the developer account holder to be 18, with a government ID and
> a card in their legal name. So a parent or guardian should create both developer accounts (and buy the
> domain), and add the team as users. On the App Store an individual account shows the account holder's
> legal name as the seller, so the listing will show the parent's name, not "MedCheck".

## Costs

| What | Cost | Who pays |
| --- | --- | --- |
| Domain (.com) | about $10 to $15 a year | parent or guardian card |
| Apple Developer Program | $99 a year | parent or guardian |
| Google Play developer account | $25 once | parent or guardian |
| Vercel, Supabase | free plans are fine to start | |

---

## Part 1: Your own domain

### Pick a name

Check these in the Vercel domain search (step 1 below); `.com` names are easiest for people to remember.

1. `medcheckapp.com` (first choice: short, says what it is)
2. `getmedcheck.com` or `trymedcheck.com`
3. `medcheck.app` (Google-run `.app` domains always use HTTPS, which suits an app; plain `medcheck.*` names may already be taken)
4. `medcheckteens.org` or `medcheckproject.org` (`.org` fits a student nonprofit project)

Avoid hyphens and numbers. Check that the name isn't another health company's brand.

### Where to buy it

**Recommended: buy it inside Vercel.** Vercel sells domains at cost, and a domain bought there is connected to the project with no DNS setup. Alternatives if you'd rather keep the domain somewhere else: Porkbun or Cloudflare Registrar (both cheap, with free WHOIS privacy). Avoid registrars that upsell add-ons at checkout.

### Steps in Vercel (buying in Vercel)

1. Vercel dashboard → the **app** project (the one at `medcheck-steel.vercel.app`) → **Settings → Domains**.
2. Click **Add Domain**, type the name, and if it's free choose **Buy**. Turn on auto-renew.
3. Vercel adds both `medcheckapp.com` and `www.medcheckapp.com`. Pick `medcheckapp.com` as the main one and let `www` redirect to it.
4. Wait until both rows show a green **Valid Configuration** (usually minutes). HTTPS certificates are made automatically.

### Steps in Vercel (bought somewhere else)

1. Vercel → app project → **Settings → Domains → Add Domain**, type `medcheckapp.com`, and accept adding `www` with a redirect.
2. Vercel shows the exact records to add. At the time of writing they are:

   | Type | Name / Host | Value |
   | --- | --- | --- |
   | A | `@` | `76.76.21.21` |
   | CNAME | `www` | `cname.vercel-dns.com` |

   Always use the values Vercel shows on screen if they differ.
3. At the registrar, open DNS settings, delete any default "parking" A or CNAME records for `@` and `www`, and add the two above. On Cloudflare, set both to **DNS only** (grey cloud).
4. Back in Vercel, wait for **Valid Configuration**. It can take up to a day, usually under an hour.

### After the domain works

1. Vercel → app project → **Settings → Environment Variables**. Set these for **Production**:
   - `SITE_URL` = `https://medcheckapp.com`
   - `VITE_SITE_URL` = `https://medcheckapp.com`
   - `VITE_WEBSITE_URL` = `https://medcheckapp.com/site` (unless the website is its own Vercel project with its own domain)
2. Switch the hard-coded addresses in the code (website pages, widgets, fallbacks) with one command, then commit it on a branch and open a pull request:
   ```bash
   node scripts/set-domain.mjs https://medcheckapp.com
   git diff   # check it
   ```
3. Supabase → **Authentication → URL Configuration**: set **Site URL** to the new domain and add `https://medcheckapp.com/**` to **Redirect URLs**, so sign-up and password-reset emails link to the new address. Keep the old vercel.app address in the list too.
4. Redeploy (merging the pull request does this). Then check: the home page, `/site/privacy.html`, a claim link, sign-in, and `/sitemap.xml`.
5. Google Search Console: add the domain as a property (DNS verification) and submit `https://medcheckapp.com/sitemap.xml`.

The old `medcheck-steel.vercel.app` address keeps working, so old links and app builds don't break.

---

## Part 2: Google Play

### Timeline

New **personal** Play developer accounts must run a **closed test with at least 12 testers who stay opted in for 14 days in a row** before they can apply for production. Google then reviews the production application (usually up to 7 days). Plan on about 3 weeks. Start this first.

### One-time setup

1. A parent or guardian creates the account at `play.google.com/console` (personal account, $25, ID check). Then **Users and permissions → Invite** the team's Google accounts.
2. Install Android Studio on any computer.
3. Make an upload key (keep it and its passwords forever, in a password manager, never in git):
   ```bash
   keytool -genkey -v -keystore medcheck-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
   Put the `.jks` file in `android/` and create `android/key.properties` (git ignores both):
   ```
   storeFile=medcheck-upload.jks
   storePassword=...
   keyAlias=upload
   keyPassword=...
   ```
   Play App Signing (on by default) keeps the real app signing key at Google, so a lost upload key can be reset.

### Build

```bash
npm install
npm run app:sync
npm run app:android      # opens Android Studio
```
In Android Studio: **Build → Generate Signed App Bundle or APK → Android App Bundle**, release. The file is `android/app/release/app-release.aab`. For every new upload, raise `versionCode` in `android/app/build.gradle` by 1.

Test it on a real phone first, including: sign-in, the AI search, a screenshot check, sharing, deleting an account, and the home screen widget.

### Play Console

1. **Create app**: name `MedCheck: Health Fact Check`, app, free.
2. **Store listing**: text from `store-listing.md`, icon `store/play-icon-512.png`, feature graphic `store/play-feature-graphic-1024x500.png`, and at least 2 phone screenshots (website/img/screens has phone-size pictures to start from).
3. **App content**: fill in every section using `store-listing.md` (privacy policy, ads, app access, content rating, target audience, data safety, health apps, government apps = no, financial features = none).
4. **Testing → Closed testing**: create a track, upload the `.aab`, add at least 12 testers by email (a Google Group is easiest), and send them the opt-in link. Everyone must install it and stay opted in for 14 days.
5. After 14 days: **Dashboard → Apply for production**. Then **Production → Create release**.

---

## Part 3: App Store

### One-time setup

1. A parent or guardian enrolls at `developer.apple.com/programs/enroll` with their Apple Account ($99 a year). Then in App Store Connect → **Users and Access**, add team members.
2. A Mac with the current Xcode. Sign Xcode in with the developer account (**Xcode → Settings → Accounts**).
3. Add the home screen widget target once (steps in `docs/widget.md`). The widget matters for review; see "Getting past App Review" below.

### Build

```bash
npm install
npm run app:sync
npm run app:ios          # opens Xcode
```
In Xcode: select the **App** target → **Signing & Capabilities** → pick the team. The bundle ID is `io.github.swarasjadhav.medcheck`. Then **Product → Archive → Distribute App → App Store Connect**. Raise the **Build** number for every upload.

The app is set to iPhone only and portrait only, so you don't need iPad screenshots. It still runs on iPads in iPhone mode. Encryption is declared exempt in `Info.plist`, so no export paperwork is asked on upload.

### App Store Connect

1. **Apps → New App**: iOS, name `MedCheck: Health Fact Check` (if taken, try `MedCheck – Evidence Checker`), primary language English (U.S.), bundle ID above, SKU `medcheck-ios`.
2. Fill in **App Information**, **Pricing (Free)**, **App Privacy**, and **Age Rating** using `store-listing.md`.
3. Screenshots: 6.9-inch iPhone size (1320 × 2868), 3 to 10 of them. Take them in the iPhone 17 Pro Max simulator with Cmd+S.
4. Install the build through **TestFlight** first and test on a real iPhone.
5. Add the **App Review notes** from `store-listing.md`, then **Submit for Review**. First reviews usually take 1 to 3 days.

### Getting past App Review

Apple rejects apps that are "just a website in a wrapper" (guideline 4.2). MedCheck has real app features, and the review notes point them out:

- A **home screen widget** with the claim of the day (finish the Xcode step in `docs/widget.md` before submitting; this is the strongest point).
- The phone's **share sheet** and **photo picker** (Check a screenshot), and **read aloud** with the phone's voices.
- **Offline** reading of saved claims, and `medcheck://` links that open the right screen.

Other points reviewers check for a health app (guidelines 1.4.1 and 5.1):

- Every evidence page says it's not medical advice and links the sources. Keep it that way.
- In-app **account deletion** (5.1.1(v)) is done.
- **AI consent** before anything goes to Gemini (5.1.2): done; mention it in the notes.
- A reviewer may ask who stands behind health information. Answer that MedCheck is an educational student project that rates published evidence and gives no personal medical advice, and link the "How we rate evidence" page.

If it's rejected, read the message in App Store Connect, reply in Resolution Center, fix, and resubmit. That's normal for a first app.

---

## When the listings are live

1. Paste the two store links into `website/site-config.js` (the "Coming soon" buttons become download buttons).
2. Update the README's "Live app" line.
