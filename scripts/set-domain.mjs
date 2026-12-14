// Switches every hard-coded MedCheck address to your own domain, in one go.
//
//   node scripts/set-domain.mjs https://medcheckapp.com
//
// Run it after the domain works in Vercel (see docs/launch.md), then commit the result.
// It changes the website pages, the home screen widgets, .env.example and the fallback
// address the app and server use. The old vercel.app address keeps working, so builds
// that are already in people's hands don't break.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const OLD = "https://medcheck-steel.vercel.app";
const input = (process.argv[2] || "").trim().replace(/\/+$/, "");

if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(input)) {
  console.error("Usage: node scripts/set-domain.mjs https://yourdomain.com");
  console.error("Give the full address starting with https://, with no path after the domain.");
  process.exit(1);
}

// Only files git tracks, so node_modules, dist and keys are never touched.
const files = execSync("git ls-files", { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !f.startsWith("scripts/set-domain.mjs") && /\.(html|js|mjs|ts|jsx|json|xml|swift|md|example)$|^\.env\.example$/.test(f));

let changed = 0;
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (!text.includes(OLD)) continue;
  writeFileSync(file, text.split(OLD).join(input));
  changed++;
  console.log("updated " + file);
}
console.log(changed ? `\nSwitched ${changed} files to ${input}. Check them with git diff, then commit.` : "Nothing to change.");
