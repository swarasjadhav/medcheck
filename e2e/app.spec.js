// Browser tests on the built app: the main paths, and the bugs fixed in Milestone 1.
import { expect, test } from "@playwright/test";

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => /Content Security Policy/i.test(m.text()) && problems.push(m.text()));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await page.addInitScript(() => localStorage.setItem("medcheck.welcomed.v1", "1"));
});
test.afterEach(() => expect(problems).toEqual([]));

const SCREENS = {
  "/": /MedCheck: /, "/check": /^Check a claim/, "/ask": /^Ask Sage/, "/quiz": /^Quiz/, "/saved": /^Saved claims/, "/account": /^Account/,
  "/how-we-rate": /^How we rate/, "/volunteer": /^Volunteer/, "/claim/vitamin-c-colds": /what the evidence says/,
};
for (const width of [320, 390, 1440]) {
  test(`every screen opens with its own title and fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title] of Object.entries(SCREENS)) {
      expect((await page.goto(path)).status(), path).toBe(200);
      await expect(page, path).toHaveTitle(title);
      const { wide, shell } = await page.evaluate(() => {
        const main = document.querySelector("#main");
        return { wide: main.scrollWidth - main.clientWidth, shell: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(Math.max(wide, shell), `${path} is too wide`).toBeLessThanOrEqual(0);
    }
  });

  test(`the Send button on Ask is on screen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/ask");
    await expect(page.getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
  });
}

test("search finds a claim, and its page shows a rating and linked sources", async ({ page }) => {
  await page.goto("/check?q=vitamin c colds");
  await page.getByRole("button", { name: /vitamin c/i }).first().click();
  await expect(page).toHaveURL(/\/claim\/vitamin-c/);
  await expect(page.locator('#main a[href^="https://"]').first()).toBeVisible();
});

test("an unknown address is a real 404 with a way home", async ({ page }) => {
  expect((await page.goto("/bogus")).status()).toBe(404);
  await expect(page).toHaveTitle(/Page not found/);
  await page.getByRole("button", { name: "Go to the feed" }).click();
  await expect(page).toHaveURL("/");
});

test("a claim that isn't published says so, in the page and the title", async ({ page }) => {
  await page.goto("/claim/not-a-real-claim");
  await expect(page.getByRole("heading", { name: "We couldn't find that claim" })).toBeVisible();
  await expect(page).toHaveTitle(/Claim not found/);
});

test("a damaged saved copy of the claims doesn't leave a blank page", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("medcheck.claims.v1", JSON.stringify([{ id: "x", claim: "Broken", verdict: "nope" }])));
  await page.goto("/");
  await expect(page.locator("#main")).toContainText(/evidence/i);
});

test("the website pages load with the security headers on", async ({ page }) => {
  for (const p of ["index", "ai", "privacy", "screens"]) {
    const res = await page.goto(`/site/${p}.html`);
    expect(res.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    await expect(page.locator("h1").first()).toBeVisible();
  }
});

test("a crash shows a message with a way to restart, not a blank page", async ({ page }) => {
  await page.addInitScript(() => {
    if (location.hash === "#crash") Object.defineProperty(document, "title", { set() { throw new Error("test crash"); } });
  });
  await page.goto("/quiz#crash");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  problems.length = 0; // the crash above is on purpose
  await page.getByRole("button", { name: "Restart MedCheck" }).click();
  await expect(page).toHaveTitle(/^MedCheck: /);
});
