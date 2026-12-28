// Runs last in `npm run build`, after the website is copied to dist/site.
//
// 1. Points the website at the site's real address. The pages in website/ (their search and
//    share tags and their "Open the app" buttons) and site-config.js say
//    https://medcheck-steel.vercel.app; this swaps in SITE_URL (see site-url.mjs), so a new
//    domain only needs a setting, not page edits.
// 2. Adds Google's verification tag to the home pages when GOOGLE_SITE_VERIFICATION is set.
// 3. Writes dist/sitemap.xml (every public page) and dist/robots.txt (points Google to it).

import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { SITE_URL, DEFAULT_SITE_URL } from "./site-url.mjs";
import { APP_PAGES } from "./prerender-claims.mjs";

const DIST = new URL("../dist/", import.meta.url);
const SITE_DIR = new URL("site/", DIST);
const SEO_BLOCK = /<!-- seo:start[^>]*-->[\s\S]*?<!-- seo:end -->/;

// Website pages, most important first. Every page here must exist in website/.
const SITE_PAGES = [
  "index.html",
  "features.html",
  "screens.html",
  "ai.html",
  "different.html",
  "why.html",
  "contact.html",
  "support.html",
  "privacy.html",
  "terms.html",
  "delete-account.html",
];

const escapeXml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function fixSitePages() {
  const verification = (process.env.GOOGLE_SITE_VERIFICATION || "").trim();
  for (const page of SITE_PAGES) {
    const file = new URL(page, SITE_DIR);
    if (!existsSync(file)) throw new Error(`The sitemap lists website/${page}, but it doesn't exist`);
    let html = await readFile(file, "utf8");
    const block = html.match(SEO_BLOCK);
    if (!block) throw new Error(`website/${page} is missing its <!-- seo:start --> ... <!-- seo:end --> block`);
    html = html.split(DEFAULT_SITE_URL).join(SITE_URL).split(new URL(DEFAULT_SITE_URL).host).join(new URL(SITE_URL).host);
    let tags = html.match(SEO_BLOCK)[0];
    if (verification && page === "index.html") {
      tags = tags.replace(
        "<!-- seo:end -->",
        `<meta name="google-site-verification" content="${escapeXml(verification)}" />\n    <!-- seo:end -->`
      );
    }
    html = html.replace(SEO_BLOCK, () => tags);
    await writeFile(file, html);
  }
  const config = new URL("site-config.js", SITE_DIR);
  await writeFile(config, (await readFile(config, "utf8")).split(DEFAULT_SITE_URL).join(SITE_URL));
}

async function claimPaths() {
  const dir = new URL("claim/", DIST);
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() && /^[a-z0-9-]+$/.test(e.name))
    .map((e) => `/claim/${e.name}`)
    .sort();
}

async function writeSitemap() {
  const entries = [
    { path: "/", priority: "1.0" },
    ...SITE_PAGES.map((p) => ({
      path: `/site/${p}`,
      priority: p === "index.html" ? "0.9" : ["privacy.html", "terms.html", "delete-account.html"].includes(p) ? "0.3" : "0.7",
    })),
    ...APP_PAGES.map((p) => ({ path: p.path, priority: "0.8" })),
    ...(await claimPaths()).map((path) => ({ path, priority: "0.6" })),
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((e) => `  <url><loc>${escapeXml(SITE_URL + e.path)}</loc><priority>${e.priority}</priority></url>`),
    "</urlset>",
    "",
  ].join("\n");
  await writeFile(new URL("sitemap.xml", DIST), xml);
  return entries.length;
}

async function writeRobots() {
  const text = [
    "# MedCheck: every public page may be shown in search.",
    "User-agent: *",
    "Allow: /",
    "# Private or team-only screens and the app's server functions.",
    "Disallow: /api/",
    "Disallow: /account",
    "Disallow: /library",
    "Disallow: /saved",
    "Disallow: /review",
    "Disallow: /volunteer",
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
  await writeFile(new URL("robots.txt", DIST), text);
}

async function main() {
  await fixSitePages();
  const count = await writeSitemap();
  await writeRobots();
  console.log(`Wrote sitemap.xml (${count} pages) and robots.txt for ${SITE_URL}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
