// Runs after `vite build` (see "build" in package.json).
//
// Link previews on iMessage, Instagram, Discord and Google don't run our app's
// JavaScript, so they can't see which claim a link points to. This script writes
// one small HTML file per claim, dist/claim/<id>/index.html, with that claim's
// title, summary and preview tags. The page still loads the same app.
//
// It also checks the claim data and stops the build if an id is missing,
// repeated, or not safe to use in a web address.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { TOPICS as BUILT_IN } from "../src/topics-data.js";
import { EVIDENCE_LEVELS } from "../src/evidence-levels.js";

import { SITE_URL } from "./site-url.mjs";

const DIST = new URL("../dist/", import.meta.url);
const SEO_BLOCK = /<!-- seo:start[^>]*-->[\s\S]*?<!-- seo:end -->/;

const escapeHtml = (text) =>
  String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// The picture link previews show (1200 by 630), from the website's folder.
const SHARE_IMAGE = `${SITE_URL}/site/img/share.png`;

// What Google reads about MedCheck as an app (schema.org). Only facts that are true today.
export function appStructuredData() {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "MedCheck",
    alternateName: "MedCheck health myth checker",
    url: `${SITE_URL}/`,
    description:
      "A free health fact check app. Search a health claim or myth and see how strong the evidence is, in plain words, with the studies linked and every rating approved by a person.",
    applicationCategory: "EducationalApplication",
    applicationSubCategory: "Health information",
    operatingSystem: "Any web browser",
    browserRequirements: "Requires JavaScript",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    image: SHARE_IMAGE,
    screenshot: `${SITE_URL}/site/img/screens/factcheck.jpg`,
    award: "First place in our district, Congressional App Challenge",
    inLanguage: "en",
  };
}

function seoTags({ title, description, path, structuredData }) {
  const url = `${SITE_URL}${path}`;
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  return [
    "<!-- seo:start -->",
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="MedCheck" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SHARE_IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="MedCheck: check the evidence behind health claims" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${t}" />`,
    `<meta name="twitter:description" content="${d}" />`,
    `<meta name="twitter:image" content="${SHARE_IMAGE}" />`,
    ...(process.env.GOOGLE_SITE_VERIFICATION && path === "/"
      ? [`<meta name="google-site-verification" content="${escapeHtml(process.env.GOOGLE_SITE_VERIFICATION)}" />`]
      : []),
    ...(structuredData
      ? [`<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, "\\u003c")}</script>`]
      : []),
    "<!-- seo:end -->",
  ].join("\n    ");
}

// Built-in claims, plus any published in Supabase (if the settings are there at build time),
// so new claims get link previews too. A failed fetch just means built-in claims only.
let TOPICS = BUILT_IN;
async function loadPublishedClaims() {
  const url = (process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return;
  try {
    const res = await fetch(`${url}/rest/v1/claims?select=id,claim,verdict,short&status=eq.published`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    const ids = new Set(BUILT_IN.map((t) => t.id));
    TOPICS = [...BUILT_IN, ...rows.filter((r) => !ids.has(r.id))];
  } catch (e) {
    console.warn(`Couldn't load claims from Supabase for link previews (${e.message}); using the built-in ones.`);
  }
}

function checkClaims() {
  const seen = new Set();
  for (const topic of TOPICS) {
    if (!topic.id || !/^[a-z0-9-]+$/.test(topic.id)) {
      throw new Error(`Claim id must use only lowercase letters, numbers and dashes: "${topic.id}"`);
    }
    if (seen.has(topic.id)) throw new Error(`Two claims share the id "${topic.id}"`);
    if (!EVIDENCE_LEVELS[topic.verdict]) {
      throw new Error(`Claim "${topic.id}" has an unknown rating "${topic.verdict}"`);
    }
    seen.add(topic.id);
  }
}

// Public app screens that get their own search title. The sitemap lists these too.
export const APP_PAGES = [
  {
    path: "/check",
    title: "Fact Check a health claim · MedCheck",
    description:
      "Type a health claim you heard, or check a screenshot of a post, and see how strong the evidence is, with the sources linked.",
  },
  {
    path: "/discover",
    title: "Discover health claims and the evidence · MedCheck",
    description: "Go through popular health claims one at a time and see what the research says about each.",
  },
  {
    path: "/radar",
    title: "Radar: new and changing health evidence · MedCheck",
    description: "Newly checked health claims, ratings that changed, and the newest studies behind them.",
  },
  {
    path: "/ask",
    title: "Ask MedCheck a health question",
    description:
      "Ask a health question and get an answer built from published research and trusted health sites, with AI summaries labeled and sources linked.",
  },
  {
    path: "/quiz",
    title: "Health myth quiz · MedCheck",
    description: "Test yourself on common health myths and see the evidence behind each answer.",
  },
  {
    path: "/how-we-rate",
    title: "How MedCheck rates evidence",
    description:
      "What each of MedCheck's four evidence levels means, from strong evidence to evidence that contradicts a claim.",
  },
];

async function main() {
  await loadPublishedClaims();
  checkClaims();

  const template = await readFile(new URL("index.html", DIST), "utf8");
  if (!SEO_BLOCK.test(template)) {
    throw new Error("dist/index.html is missing the <!-- seo:start --> ... <!-- seo:end --> block");
  }

  // Home page: same text as before, plus preview tags.
  const home = template.replace(
    SEO_BLOCK,
    seoTags({
      title: "MedCheck: free health fact checker for myths and claims",
      description:
        "Check a health claim or myth and see what the evidence says, in plain words. Every rating links to the real studies behind it and is approved by a person.",
      path: "/",
      structuredData: appStructuredData(),
    })
  );
  await writeFile(new URL("index.html", DIST), home);

  // The app's other public screens get their own page too, so search results and
  // shared links show the right title. Library, Account and the team screens are left out.
  for (const page of APP_PAGES) {
    const html = template.replace(SEO_BLOCK, seoTags(page));
    const dir = new URL(`${page.path.slice(1)}/`, DIST);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL("index.html", dir), html);
  }

  // One page per claim.
  for (const topic of TOPICS) {
    const level = EVIDENCE_LEVELS[topic.verdict].label;
    const html = template.replace(
      SEO_BLOCK,
      seoTags({
        title: `"${topic.claim}": what the evidence says · MedCheck`,
        description: `${level}. ${topic.short}`,
        path: `/claim/${topic.id}`,
      })
    );
    const dir = new URL(`claim/${topic.id}/`, DIST);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL("index.html", dir), html);
  }

  console.log(`Wrote link-preview pages for ${TOPICS.length} claims (site: ${SITE_URL})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
