// Copies the introduction website (website/) into the app's build at dist/site/, so the app's
// address also serves it at /site. The website can still be its own Vercel project with root "website".
import { cpSync, existsSync, rmSync } from "node:fs";

const out = "dist/site";
if (existsSync(out)) rmSync(out, { recursive: true });
cpSync("website", out, {
  recursive: true,
  filter: (src) => !/(^|[\\/])(README\.md|vercel\.json)$/.test(src),
});
console.log("Copied the website to " + out);
