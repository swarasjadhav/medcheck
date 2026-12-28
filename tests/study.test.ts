import { test } from "node:test";
import assert from "node:assert/strict";
import { notesFor, ratingNotes } from "../api/_lib/study-notes.js";
import { parsePubMedXml } from "../api/_lib/pubmed.js";
import { conclusionOf, limitsOf, peopleOf, sentences, studyCard, typeOf } from "../api/_lib/study.js";
import { compare, explain, hardWords, WAYS } from "../src/lib/study-explain.js";
import { agreement, citedText, notedSources, sides, whyRating } from "../src/lib/why-rating.js";
import { provenance, reviewStatus } from "../src/lib/provenance.js";

const CLAIM = { claim: "Sugar makes children hyperactive", verdict: "contradicts" };
const draft = (last = "Good evidence against the claim, so: Contradicts", claim = CLAIM.claim) => ({
  claim,
  ai: {
    trace: [
      "PMID 7474248: systematic review meta analysis, weight 4, no effect",
      "PMID 111: observational study, weight 1, supports, link only",
      "PMID 222: case report, weight 0, supports",
      "PMID 333: randomized trial, weight 3, no effect, not about this claim",
      "Website S1: health site, weight 1, contradicts",
      last,
    ],
    websites: [{ id: "S1", url: "https://medlineplus.gov/sugar/" }],
    cited: { sentences: [{ text: "Trials found no change.", pmids: ["7474248"], sites: [] }, { text: "Edited since.", pmids: ["111"], sites: [] }] },
  },
});
const topic = {
  ...CLAIM, checkedBy: "team", explanation: "Trials found no change. Parents may still expect one.",
  sources: [{ pmid: "7474248", url: "https://pubmed.ncbi.nlm.nih.gov/7474248/", type: "Meta-analysis" }, { url: "https://medlineplus.gov/sugar" }, { pmid: "111", url: "https://pubmed.ncbi.nlm.nih.gov/111/", type: "Observational study" }],
};

test("study notes keep what each source found, and drop studies about something else", () => {
  const n = ratingNotes(draft(), CLAIM)!;
  assert.deepEqual(n.studies.map((s) => [s.pmid ?? s.url, s.finding, s.counted, s.link_only]), [
    ["7474248", "against", true, false], ["111", "supports", true, true], ["222", "supports", false, false], ["https://medlineplus.gov/sugar/", "against", true, false],
  ]);
  assert.equal(n.rule, "good_against");
});

test("notes from before a rating changed, or for other wording, are never shown", () => {
  assert.equal(ratingNotes(draft("Good studies consistently support it, so: Strong"), CLAIM), null);
  assert.equal(ratingNotes(draft(undefined, "Sugar causes ADHD"), CLAIM), null);
  assert.equal(ratingNotes({ claim: CLAIM.claim }, CLAIM), null);
  assert.ok(notesFor([draft("Good studies consistently support it, so: Strong"), draft()], CLAIM));
});

test("the page sorts sources by which way they point, and says when they disagree", () => {
  const noted = notedSources(topic, ratingNotes(draft(), CLAIM));
  assert.deepEqual(noted.map((n: any) => n.number), [1, 2, 3], "a website matches with or without the last slash");
  assert.deepEqual(sides(noted).map((s) => [s.id, s.list.length]), [["supports", 1], ["against", 2]]);
  assert.match(agreement(noted)!, /^No\./);
});

test("a claim without notes says so and never sorts its sources", () => {
  const w = whyRating(topic, null);
  assert.equal(w.hasNotes, false);
  assert.deepEqual(w.sides, []);
  assert.match(w.lead, /^Our team rated this Contradicts/);
  assert.doesNotMatch(whyRating({ ...topic, checkedBy: "ai_checker" }, null).lead, /our team/i);
});

test("source numbers only go on sentences that are still in the explanation, and no text is lost", () => {
  const parts = citedText(topic, ratingNotes(draft(), CLAIM));
  assert.equal(parts.map((p: any) => p.text).join(""), topic.explanation);
  assert.deepEqual(parts.map((p: any) => p.numbers), [[1], []]);
});

const xml = (abstract: string, title = "Sugar and behavior in children: a meta-analysis", types = "<PublicationType>Journal Article</PublicationType>") => parsePubMedXml(
  `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">7474248</PMID><Article><Journal><JournalIssue><PubDate><Year>1995</Year><Month>Nov</Month></PubDate></JournalIssue><Title>JAMA</Title></Journal><ArticleTitle>${title}</ArticleTitle><Abstract>${abstract}</Abstract><AuthorList><Author><LastName>Wolraich</LastName><ForeName>Mark</ForeName><Initials>M</Initials></Author></AuthorList><PublicationTypeList>${types}</PublicationTypeList></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`)[0];
const FULL = '<AbstractText Label="METHODS">We included 23 studies with 47 471 adults. Risk of bias was assessed with a high risk of bias tool.</AbstractText><AbstractText Label="RESULTS">The effect was small (SMD 0.05, 95% CI -0.1 to 0.2). There was substantial heterogeneity between trials.</AbstractText><AbstractText Label="CONCLUSIONS">Sugar does not affect behavior.</AbstractText>';

test("a study card has only facts from the paper's own record", () => {
  const c = studyCard(xml(FULL));
  assert.deepEqual([c.type, c.people, c.studies, c.conclusion, c.limits, c.year], ["Meta-analysis", "47,471 adults", "23 studies", "Sugar does not affect behavior.", "There was substantial heterogeneity between trials.", 1995]);
  assert.match(c.authors[0], /Wolraich/);
  assert.ok(!JSON.stringify(c).includes("Risk of bias was assessed"), "the summary itself is never sent");
});

test("what isn't in the record is left out, not guessed", () => {
  const c = studyCard(xml("<AbstractText>We looked at sugar.</AbstractText>", "Sugar and behavior"));
  assert.deepEqual([c.type, c.people, c.studies, c.conclusion, c.results, c.limits], [null, null, null, null, null, null]);
  assert.equal(peopleOf(xml("<AbstractText>Data from 2019 participants were pooled.</AbstractText>")), null, "a year isn't a count");
  assert.equal(peopleOf(xml("<AbstractText>We included 125810 individuals.</AbstractText>")), "125,810 individuals");
  assert.equal(limitsOf(xml('<AbstractText Label="METHODS">Low quality evidence was examined.</AbstractText>')), null);
  assert.equal(conclusionOf(xml(`<AbstractText Label="CONCLUSIONS">${"Very long ".repeat(50)}sentence.</AbstractText>`)), null, "never half a sentence");
  assert.equal(typeOf({ publicationTypes: [], title: "Protocol for a systematic review of sugar" }), null);
  assert.equal(sentences("Sugar vs. placebo was tested. It did nothing.").length, 2);
});

test("every way of explaining a study works with a full record and with an empty one", () => {
  const studies = [studyCard(xml(FULL)), studyCard(xml("", "Sugar"))];
  const note = notedSources(topic, ratingNotes(draft(), CLAIM))[0];
  for (const s of studies) for (const w of WAYS.filter((x) => x.id !== "compare")) for (const n of [note, null]) {
    const blocks = explain(w.id, s, { topic, note: n, year: 2026 });
    assert.ok(blocks.length > 0, w.id);
    assert.doesNotMatch(JSON.stringify(blocks), /undefined|null/);
  }
  const { rows, verdict } = compare(studies[0], { ...studies[1], type: "Observational study" });
  assert.match(verdict, /meta-analysis tells you more than an observational study/);
  assert.ok(rows.every((r: any[]) => r.length === 3 && r.every(Boolean)));
});

test("a withdrawn paper is flagged first in every view", () => {
  const s = { ...studyCard(xml(FULL)), notice: "retracted" };
  for (const w of WAYS.filter((x) => x.id !== "compare")) assert.match((explain(w.id, s, { topic })[0] as any).warn, /withdrawn/);
  assert.match(compare(s, studyCard(xml(FULL))).verdict, /first paper was withdrawn/);
});

test("hard words don't match everyday ones", () => {
  assert.deepEqual(hardWords("Coffee or tea, and more"), []);
  assert.equal(hardWords("OR 1.2, p = 0.03").length, 2);
});

test("AI claims say Under review, and Updated needs a changed rating", () => {
  assert.equal(provenance({ checkedBy: "ai_checker", aiAssisted: true }).status, "Under review");
  assert.equal(provenance({ checkedBy: "team", aiAssisted: true }).status, "Team reviewed");
  const h = (o: string, n: string) => [{ kind: "updated", old_verdict: o, new_verdict: n, created_at: "2026-12-20" }];
  assert.equal(reviewStatus({ checkedBy: "team" }, h("limited", "limited") as never).updated, null);
  assert.equal(reviewStatus({ checkedBy: "team" }, h("strong", "limited") as never).updated, "2026-12-20");
});
