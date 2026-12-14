# MedCheck website

Plain HTML and CSS, no build step. This is the public site for MedCheck: the home page, privacy policy, terms, help page and account-deletion page that the App Store and Google Play ask for.

| Page | Address after deploy |
| --- | --- |
| `index.html` | `/` (Home tab) |
| `why.html` | `/why` (Our story) |
| `features.html` | `/features` (Features) |
| `different.html` | `/different` (Why it's different) |
| `screens.html` | `/screens` (See the app) |
| `ai.html` | `/ai` (How we check facts) |
| `contact.html` | `/contact` (Get the app) |
| `privacy.html` | `/privacy` |
| `terms.html` | `/terms` |
| `support.html` | `/support` |
| `delete-account.html` | `/delete-account` |

## Tabs

Each topic is its own page, and the tab bar at the top of every page shows which one you're on. To add or rename a tab, change the `<nav class="tabs">` block on every page the same way, and mark the page's own tab with `aria-current="page"`.

## Before you publish

1. Check that `medcheck.contact@gmail.com` is still the team email on every page.
2. Have a parent, teacher or adviser read `privacy.html` and `terms.html`.
3. When the store listings go live, paste the two store links into `site-config.js`. The "Coming soon" buttons turn into download buttons. That's the only file to change.

## Preview on your computer

```bash
cd website
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy on Vercel (a second project from the same repo)

1. Vercel → Add New → Project → import `swarasjadhav/medcheck` again.
2. Project name: `medcheck-website`. Root Directory: `website`. Framework Preset: Other. Leave the build command empty.
3. Deploy. `vercel.json` in this folder turns on clean addresses, so `privacy.html` is served at `/privacy`.
4. In the **app** project on Vercel, set `VITE_WEBSITE_URL` to this site's address and redeploy, so the app's Account screen links here.

## Also served by the app at /site

`npm run build` copies this folder into the app's build as `dist/site`, so the app's own address shows the website at `/site` (for example `https://medcheck-steel.vercel.app/site` once it's merged). That's why every link in these pages is relative (`styles.css`, `privacy.html`), so the pages work both at `/site` and on their own.

## App pictures

`img/screens/` holds pictures of the real web app, taken at phone size (500 by 940). To replace one, take a new screenshot at the same size and keep the file name. The Ask picture on the home page is drawn in HTML, in the `phone-drawn` block of `screens.html`.

## Search engines and your own domain

`npm run build` makes everything Google needs. Nothing here has to be edited by hand.

| What | Where it comes from |
| --- | --- |
| `/sitemap.xml` | `scripts/seo-site.mjs`: the website pages, the app's public screens (Fact Check, Ask, Quiz, How we rate) and one page per published claim |
| `/robots.txt` | `scripts/seo-site.mjs`: lets search engines in, keeps out Account, Saved, the team screens and `/api/`, and points to the sitemap |
| Each website page's title, description, share picture and canonical address | the `<!-- seo:start -->` block at the top of each page |
| The app's titles and share tags | `scripts/prerender-claims.mjs` |
| MedCheck's app details for Google (schema.org) | the home page of the website and of the app |
| Share picture (1200 by 630) | `img/share.png` |

**Moving to your own domain.** Add the domain to the app's project in Vercel. Vercel then builds with it, so the sitemap, robots.txt, every canonical address, the share links and the "Open the app" buttons switch on the next deploy. To be sure, also set `SITE_URL` (for example `https://medcheck.org`) under Settings, Environment Variables, and redeploy. The one place the address is read is `scripts/site-url.mjs`.

**Google Search Console.** Add the site as a property. If Google offers the HTML tag way to verify, copy only the code inside `content="..."`, set it as `GOOGLE_SITE_VERIFICATION` in Vercel, and redeploy. With your own domain, the DNS way is simpler and needs no change here. Then submit `https://<your address>/sitemap.xml` under Sitemaps.
