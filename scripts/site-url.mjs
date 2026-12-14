// The one place the build steps get the site's public address from.
//
// Order: SITE_URL, then VITE_SITE_URL (the app uses the same one), then the production
// address Vercel sets during builds, then the current Vercel address.
//
// When MedCheck gets its own domain, add the domain in Vercel. Vercel then sets
// VERCEL_PROJECT_PRODUCTION_URL to it, so the sitemap, robots.txt and every page's
// search and share tags switch over on the next deploy. To be sure, also set SITE_URL
// (for example https://medcheck.org) in Vercel's Environment Variables.
export const DEFAULT_SITE_URL = "https://medcheck-steel.vercel.app";

export const SITE_URL = (
  process.env.SITE_URL ||
  process.env.VITE_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : DEFAULT_SITE_URL)
).replace(/\/+$/, "");
