import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { noDashes } from "../api/_lib/text.js";
// @ts-ignore plain JS module
import { noDashes as noDashesApp } from "../src/lib/no-dashes.js";
// @ts-ignore plain JS module
import { buildSubmission } from "../src/lib/volunteer-form.js";
import { draftClaim } from "../api/_lib/agent.js";
import { fakeAsk, GOOD_SUMMARY, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

const cases: [string, string][] = [
  ["Yes — multiple trials show a benefit.", "Yes, multiple trials show a benefit."],
  ["Real but small—not a cure.", "Real but small, not a cure."],
  ["It helps – a little.", "It helps, a little."],
  ["— Starts with a dash", "Starts with a dash"],
  ["Ends with a dash —", "Ends with a dash"],
  ["Before a period —.", "Before a period."],
  ["A WHO review, 2010–2025", "A WHO review, 2010–2025"], // a number range stays
  ["No dashes here.", "No dashes here."],
];

test("em dashes become commas, the same way on the server and in the app", () => {
  for (const [input, want] of cases) {
    assert.equal(noDashes(input), want, input);
    assert.equal(noDashesApp(input), want, input);
  }
  assert.equal(noDashes(null), null);
});

test("an AI summary never keeps an em dash, and the AI is told not to write one", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const dashed = {
    ...GOOD_SUMMARY,
    short: "Walking after meals helps — a little.",
    sentences: GOOD_SUMMARY.sentences.map((l) => ({ ...l, text: `${l.text.replace(/\.$/, "")} — in trials.` })),
  };
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ sort: { category: "general_health_claim" }, words: { topic: ["walking"], outcome: ["blood sugar"] }, notes: { studies: SUPPORTING_NOTES }, summary: dashed }, log), findEvidence: async () => RECORDS,
  });
  assert.equal(d.status, "ai_draft");
  const all = [d.short, ...d.sentences!.map((l) => l.text), ...d.limitations!.map((l) => l.text), d.would_change].join(" ");
  assert.doesNotMatch(all, /[—―]/);
  assert.equal(d.short, "Walking after meals helps, a little.");
  assert.match(log[0].system, /Never use em dashes/);
});

test("volunteer text loses its em dashes, but titles and links stay as given", () => {
  const { content } = buildSubmission({
    claim: "Cracking your knuckles causes arthritis",
    short: "No — studies don't find a link.",
    explanation: "Studies comparing people who crack their knuckles with people who don't found no difference — in arthritis.",
    limitations: "Most studies were small — and looked back in time.",
    wouldChange: "A large study following people for years that found a link.",
    verdict: "contradicts",
    sources: [{ url: "https://www.who.int/x", title: "Review — 2010–2025", publisher: "WHO", year: "2025" }],
  });
  assert.ok(content);
  assert.equal(content.short, "No, studies don't find a link.");
  assert.doesNotMatch(JSON.stringify([content.short, content.explanation, content.limitations]), /—/);
  assert.equal(content.sources[0].title, "Review — 2010–2025");
});

test("no em dash in the app's or the website's own text", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(jsx?|tsx?|html|css|json|txt|md)$/.test(name)) files.push(p);
    }
  };
  for (const dir of ["src", "website", "public", "data"]) { try { walk(dir); } catch { /* folder may not exist */ } }
  files.push("index.html");
  const found = files.filter((f) => readFileSync(f, "utf8").includes("—"));
  assert.deepEqual(found, []);
});
