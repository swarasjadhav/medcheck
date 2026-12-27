import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  // A made-up site name instead of localhost: on localhost the app calls the live site's API
  // (publicOrigin in src/config.js), and tests must never reach it.
  use: {
    baseURL: "http://medcheck.test:5198",
    launchOptions: { args: ["--no-proxy-server", "--host-resolver-rules=MAP medcheck.test 127.0.0.1, MAP * ~NOTFOUND"] },
    viewport: { width: 390, height: 844 }, serviceWorkers: "block",
  },
  webServer: { command: "node scripts/serve-dist.mjs", url: "http://localhost:5198", reuseExistingServer: false },
});
