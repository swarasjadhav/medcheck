// Takes the store screenshots and the website's app pictures from the live app.
//
//   node scripts/store-screenshots.mjs                 # from SITE_URL (see site-url.mjs)
//   node scripts/store-screenshots.mjs https://...     # from another address, such as a Vercel preview
//
// Needs Playwright, which isn't one of the app's packages: npm install --no-save playwright && npx playwright install chromium
// Writes:
//   store/app-store-6.9/*.png   1320 x 2868, the App Store's 6.9-inch iPhone size
//   store/play-phone/*.png      1080 x 2160, a 9:16-to-2:1 phone size Google Play accepts
//   website/img/screens/*.jpg   500 x 940, the pictures on the website
// The welcome tour is skipped on every screen except "welcome".
import { mkdirSync, renameSync } from "node:fs";
import { chromium } from "playwright";
import { SITE_URL } from "./site-url.mjs";

const BASE = (process.argv[2] || SITE_URL).replace(/\/+$/, "");
const CLAIM = "/claim/knuckle-cracking-arthritis";

const SCREENS = {
  feed: { path: "/" },
  check: { path: "/check" },
  quiz: { path: "/quiz" },
  radar: { path: "/radar" },
  ratings: { path: "/how-we-rate" },
  detail: { path: CLAIM },
  sources: {
    path: CLAIM,
    after: async (page) => {
      await page.getByRole("heading", { name: "Kinds of evidence", exact: true }).evaluate((e) => e.scrollIntoView({ block: "start" }));
      await page.mouse.move(200, 400);
      await page.mouse.wheel(0, -70);
    },
  },
  ask: {
    path: "/ask",
    after: async (page) => {
      await page.getByText("Does cracking your knuckles cause arthritis").first().click();
      await page.waitForTimeout(4000);
    },
  },
  welcome: { path: "/", showWelcome: true },
};

const SETS = [
  { dir: "store/app-store-6.9", width: 440, height: 956, scale: 3, type: "png", screens: ["feed", "detail", "check", "ask", "quiz", "radar"] },
  { dir: "store/play-phone", width: 360, height: 720, scale: 3, type: "png", screens: ["feed", "detail", "check", "ask", "quiz", "radar"] },
  { dir: "website/img/screens", width: 500, height: 940, scale: 1, type: "jpeg", screens: ["feed", "check", "ask", "detail", "sources", "quiz", "ratings", "welcome"] },
];

const browser = await chromium.launch();
for (const set of SETS) {
  mkdirSync(set.dir, { recursive: true });
  for (const name of set.screens) {
    const screen = SCREENS[name];
    const context = await browser.newContext({
      viewport: { width: set.width, height: set.height },
      deviceScaleFactor: set.scale,
      isMobile: true,
      hasTouch: true,
    });
    if (!screen.showWelcome) {
      await context.addInitScript(() => {
        try { localStorage.setItem("medcheck.welcomed.v1", new Date().toISOString()); } catch {}
      });
    }
    const page = await context.newPage();
    await page.goto(BASE + screen.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    if (screen.after) await screen.after(page);
    await page.waitForTimeout(500);
    const ext = set.type === "jpeg" ? "jpg" : "png";
    await page.screenshot({ path: `${set.dir}/${name}.${ext}`, type: set.type, quality: set.type === "jpeg" ? 85 : undefined });
    await context.close();
    console.log(`${set.dir}/${name}.${ext}`);
  }
}
await browser.close();
// The website calls the Fact Check picture factcheck.jpg.
renameSync("website/img/screens/check.jpg", "website/img/screens/factcheck.jpg");
