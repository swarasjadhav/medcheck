// What a search shows: the claim that answers it, how much research there is, and what studies said.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { keyFindings, keySentence, sentencesOf } from "../api/_lib/key-findings.js";
const { answerFor, matchClaims } = (await import("../src/lib/match.js")) as any;
const { evidenceSummary } = (await import("../src/lib/research-view.js")) as any;

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const CLAIMS = fixture("rated-claims");
const QUESTIONS = fixture("everyday-questions") as { asks: [string, string][]; different: string[] };
const got = (q: string) => { const a = answerFor(CLAIMS, q); return a ? `${a.match}: ${a.topic.claim}` : "none"; };

test("everyday wordings find the claim we've rated, and never a different claim", () => {
  const missed = QUESTIONS.asks.filter(([q, claim]) => {
    const a = answerFor(CLAIMS, q);
    if (a) assert.ok(a.topic.claim.startsWith(claim), `${q} found: ${a.topic.claim}`);
    return !a;
  });
  assert.ok(missed.length <= 8, `missed ${missed.length}: ${missed.map((m) => m[0]).join("; ")}`);
});

test("questions we haven't rated are never said to be the same as a claim we have", () => {
  // Yoga is one of the other wordings the team saved for "Exercise helps treat depression".
  const same = QUESTIONS.different.filter((q) => answerFor(CLAIMS, q)?.match === "same" && q !== "does yoga help depression");
  assert.deepEqual(same, []);
  assert.ok(QUESTIONS.different.filter((q) => answerFor(CLAIMS, q)).length <= 12);
});

test("every rated claim finds itself", () => {
  for (const c of CLAIMS) assert.equal(got(c.claim), `same: ${c.claim}`);
});

test("vitamin C and vitamin D are different vitamins", () => {
  assert.equal(got("does vitamin d prevent colds"), "same: Vitamin D supplements prevent colds and the flu");
  assert.equal(got("does vitamin c prevent colds"), "same: Vitamin C prevents the common cold");
  assert.equal(got("does vitamin c help acne"), "none");
});

test("the other way round, another group or a cure instead of prevention is only close", () => {
  for (const q of ["do eggs lower cholesterol", "does chocolate help acne", "is smoking safer than vaping", "echinacea cures colds", "coffee does not stunt your growth", "does social media cause depression", "does acne cause stress"]) {
    assert.match(got(q), /^near: /, q);
  }
});

test("a question about babies or pregnancy never gets a general rating", () => {
  for (const q of ["does honey help a baby's cough", "does honey help a cough in infants", "does caffeine help you focus while pregnant"]) assert.equal(got(q), "none", q);
});

test("one word that fits many claims isn't an answer", () => {
  for (const q of ["what causes acne", "how do i lose weight", "is creatine safe for teens", "", "???"]) assert.equal(got(q), "none", q);
  assert.deepEqual(matchClaims(null, "does coffee stunt growth"), []);
});

const IDEAS = [["creatine"], ["hair loss", "alopecia"]];
const rec = (abstract: string, sections?: { label: string; text: string }[]) => ({ abstract, ...(sections ? { sections } : {}) });

test("a quote is the study's own sentence, word for word, from its conclusion", () => {
  const conclusion = "Creatine did not cause hair loss in this trial (vs. placebo). More research is needed on creatine and hair loss.";
  assert.equal(keySentence(rec(`x ${conclusion}`, [{ label: "RESULTS", text: "Creatine raised hair loss worries." }, { label: "CONCLUSIONS", text: conclusion }]), IDEAS), "Creatine did not cause hair loss in this trial (vs. placebo).");
  assert.deepEqual(sentencesOf("It beat vs. A placebo. It was fine."), ["It beat vs. A placebo.", "It was fine."]);
});

test("a sentence with a dose, advice, statistics, a plan or only half the claim is never quoted", () => {
  for (const s of [
    "Creatine at 5 g a day did not cause any hair loss in these men.",
    "Doctors should recommend creatine because it does not cause hair loss.",
    "Creatine showed no effect on hair loss in either group (P < 0.05).",
    "A nonlinear association of creatine with hair loss was not observed (P for nonlinearity = 0.214).",
    "We aimed to test whether creatine is associated with hair loss.",
    "Further research is needed on whether creatine causes hair loss.",
    "Creatine improved strength in all of the groups that were tested here.",
  ]) assert.equal(keySentence(rec(s), IDEAS), null, s);
});

const paper = (pmid: string, kind: string, over = {}) => ({ key: pmid, pmid, title: `Creatine and hair loss ${pmid}`, url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, journal: "J", year: 2020 + Number(pmid), kind, relevance: 50, role: "direct", read: true, ...over });
const evidence = (papers: object[], over = {}) => ({
  claim: "Creatine causes hair loss", complete: true, ideas: IDEAS, papers,
  records: papers.map((p: any) => ({ pmid: p.pmid, abstract: `Creatine was not linked to hair loss in study ${p.pmid}.` })), ...over,
}) as any;

test("reviews are quoted before trials, and lab, animal, background and retracted papers never are", () => {
  const list = [paper("1", "Observational study"), paper("2", "Randomized trial"), paper("3", "Meta-analysis"), paper("4", "Lab study"), paper("5", "Animal study"),
    paper("6", "Meta-analysis", { role: "context" }), paper("7", "Meta-analysis", { notice: { kind: "retracted" } }), paper("8", "Meta-analysis", { title: "Something else" })];
  assert.deepEqual(keyFindings(evidence(list)).map((f) => f.kind), ["Meta-analysis", "Randomized trial", "Observational study"]);
  assert.equal(keyFindings(evidence(Array.from({ length: 9 }, (_, i) => paper(String(i + 1), "Meta-analysis")))).length, 4);
});

test("nothing is quoted from a search that didn't finish, or for a question about safety", () => {
  assert.deepEqual(keyFindings(evidence([paper("1", "Meta-analysis")], { complete: false })), []);
  assert.deepEqual(keyFindings(evidence([paper("1", "Meta-analysis")], { claim: "Is creatine safe for hair loss" })), []);
});

test("the count of research uses only papers that name the claim, and never says true or false", () => {
  const s = evidenceSummary({ complete: true, papers: [paper("1", "Meta-analysis"), paper("2", "Guideline"), paper("3", "Randomized trial"), paper("4", "Study"), paper("9", "Meta-analysis", { role: "context" }), paper("8", "Meta-analysis", { read: false })] });
  assert.deepEqual(s.counts.map((c: any) => [c.id, c.count]), [["reviews", 2], ["trials", 1], ["other", 1]]);
  assert.equal(s.newest, 2024);
  assert.doesNotMatch(JSON.stringify(s), /true|false|proven|strong evidence|supports|contradict/i);
  assert.equal(evidenceSummary({ complete: false, papers: [paper("1", "Meta-analysis")] }), null);
  assert.equal(evidenceSummary({ papers: [] }), null);
  assert.equal(evidenceSummary(undefined), null);
});
