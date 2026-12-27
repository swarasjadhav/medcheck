import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutClaim, findQuickLinks, quickWords } from "../api/_lib/quicklinks.js";
import { CONSENT_VERSION, runQuick, type QuickDeps as RunDeps } from "../api/_lib/answer.js";
import type { ResearchDeps } from "../api/_lib/research.js";
import { fakeSearch } from "./helpers.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";

const rec = (pmid: string, title: string): PubMedRecord => ({ pmid, title, journal: "Nutrients", year: 2021, publicationTypes: ["Systematic Review"], abstract: "Chewing gum and attention were studied." });

function fake(over: Partial<ResearchDeps> = {}) {
  const terms: string[] = [];
  const d = fakeSearch({
    esearch: async (term) => { terms.push(term); return { count: 1, pmids: ["111"] }; },
    efetch: async (pmids) => pmids.map((p) => rec(p, "Chewing gum and attention: a systematic review")),
    medlineplus: async () => [
      { url: "https://medlineplus.gov/a.html", title: "Chewing gum and focus", summary: ["Gum chewing and attention."] },
      { url: "https://medlineplus.gov/gum.html", title: "Gum Disease", summary: ["Periodontal disease."] },
    ],
    ...over,
  });
  return { d, terms };
}

test("quick words keep what the claim is about and drop common words", () => {
  assert.deepEqual(quickWords("Does chewing gum help you focus?"), ["chewing", "gum", "focus"]);
  assert.deepEqual(quickWords("Is it true?"), []);
  // An everyday question with one real word searches that word with "health".
  assert.deepEqual(quickWords("is sugar bad for you"), ["sugar", "health"]);
  assert.deepEqual(quickWords("are vegetables good"), ["vegetables", "health"]);
  assert.ok(quickWords("a b c d e f g h one two three four five six seven").length <= 5);
});

test("a page counts only when it names most of the claim's words", () => {
  const words = ["chewing", "gum", "focus"];
  assert.equal(aboutClaim("Chewing gum and focus", words), true);
  assert.equal(aboutClaim("Gum Disease: periodontal disease", words), false);
});

test("instant links: MedlinePlus pages about the claim first, then PubMed studies, with no rating", async () => {
  const { d, terms } = fake();
  const links = await findQuickLinks("Does chewing gum help you focus?", d);
  assert.deepEqual(links.map((l) => l.source), ["MedlinePlus", "PubMed"]);
  assert.equal(links[0].url, "https://medlineplus.gov/a.html");
  assert.equal(links[1].url, "https://pubmed.ncbi.nlm.nih.gov/111/");
  assert.match(links[1].detail ?? "", /Nutrients, 2021/);
  for (const l of links) assert.deepEqual(Object.keys(l).sort().filter((k) => !["title", "url", "source", "detail"].includes(k)), []);
  // The first search needs every idea in the claim, under any of its names.
  assert.match(terms[0], /"chewing"\[tiab\].*AND.*"gum"\[tiab\].*AND.*"focus"\[tiab\] OR "attention"\[tiab\]/);
});

test("instant links: a claim with no real words gets none, and a slow or broken lookup is left out", async () => {
  const { d } = fake();
  assert.deepEqual(await findQuickLinks("is it true?", d), []);
  const slow = fake({ medlineplus: () => new Promise(() => {}) }).d;
  const links = await findQuickLinks("Does chewing gum help you focus?", slow, 50);
  assert.deepEqual(links.map((l) => l.source), ["PubMed"]);
  const broken = fake({ esearch: async () => { throw new Error("down"); } }).d;
  assert.deepEqual((await findQuickLinks("Does chewing gum help you focus?", broken)).map((l) => l.source), ["MedlinePlus"]);
});

function run(over: Partial<RunDeps> = {}) {
  const asked: string[] = [];
  const d: RunDeps = {
    enabled: async () => true,
    userId: "u1",
    isBlocked: async () => false,
    consentVersion: async () => CONSENT_VERSION,
    links: async (c) => { asked.push(c); return [{ title: "T", url: "https://medlineplus.gov/t.html", source: "MedlinePlus" }]; },
    ...over,
  };
  return { d, asked };
}

test("the instant answer has the same sign-in, block and consent checks as the full answer", async () => {
  assert.equal((await runQuick("Chewing gum helps you focus", run({ enabled: async () => false }).d)).http, 503);
  assert.equal((await runQuick("Chewing gum helps you focus", run({ userId: null }).d)).http, 401);
  assert.equal((await runQuick("Chewing gum helps you focus", run({ isBlocked: async () => true }).d)).http, 403);
  const c = await runQuick("Chewing gum helps you focus", run({ consentVersion: async () => 0 }).d);
  assert.equal(c.body.error, "consent_needed");
});

test("doses, emergencies and personal questions get no links; a general claim gets links and nothing else", async () => {
  for (const q of ["How many mg of melatonin should I take", "I took an overdose of pills"]) {
    const { d, asked } = run();
    const r = await runQuick(q, d);
    assert.notEqual(r.body.status, "links", q);
    assert.ok(r.body.message, q);
    assert.deepEqual(asked, [], q);
  }
  for (const q of ["Should I stop taking my antidepressant", "I have a rash on my arm that won't go away"]) {
    const { d, asked } = run();
    const r = await runQuick(q, d);
    assert.equal(r.body.status, "advice", q);
    assert.deepEqual(r.body.links, [], q);
    assert.deepEqual(asked, [], q);
  }
  const { d } = run();
  const r = await runQuick("Chewing gum helps you focus", d);
  assert.equal(r.body.status, "links");
  assert.deepEqual(Object.keys(r.body).sort(), ["links", "status"]);
  const failing = await runQuick("Chewing gum helps you focus", run({ links: async () => { throw new Error("x"); } }).d);
  assert.deepEqual(failing.body.links, []);
  assert.match(String(failing.body.incomplete), /didn.t finish/);
});
