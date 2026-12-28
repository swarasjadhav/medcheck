// The research engine: searches, failures, merging, screening and what the AI reads.
// No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { abstractFor, MAX_ABSTRACT } from "../api/_lib/abstracts.js";
import { claimIdeas } from "../api/_lib/concepts.js";
import type { WideHit } from "../api/_lib/europepmc.js";
import { failureOf, parsePubMedXml, SearchError, type PubMedRecord } from "../api/_lib/pubmed.js";
import { cleanTerms, kindOf, limits, newPapers, planSearches, research, screen } from "../api/_lib/research.js";
import { parseCrossref } from "../api/_lib/crossref.js";
import { parseOpenAlex } from "../api/_lib/openalex.js";
import { strayNumbers } from "../api/_lib/numbers.js";
import { fakeSearch } from "./helpers.js";

const CLAIM = "Does coffee stain teeth?";
const rec = (pmid: string, over: Partial<PubMedRecord> = {}): PubMedRecord =>
  ({ pmid, title: `Coffee and tooth discoloration ${pmid}`, journal: "J", year: 2020, publicationTypes: [], abstract: "Coffee changed tooth color in 40 volunteers.", ...over });
const hit = (id: string, over: Partial<WideHit> = {}): WideHit =>
  ({ id, source: "MED", title: `T${id}`, journal: "J", year: 2020, pubTypes: [], abstract: "Coffee stains teeth.", preprint: false, openAccess: true, withdrawn: false, url: `https://europepmc.org/article/MED/${id}`, ...over });

test("a claim's ideas keep whole names together", () => {
  assert.equal(claimIdeas("Does vitamin D help prevent colds?")[0][0], "vitamin d");
  assert.deepEqual(claimIdeas("Do green tea bags help with dark eye circles?").map((i) => i[0]), ["green tea", "dark eye circles"]);
  assert.ok(claimIdeas(CLAIM)[1].includes("discoloration"));
});

test("the search plan covers reviews, no-effect studies, Cochrane, trials and scientific names", () => {
  const terms = cleanTerms({ exposure: ["coffee"], outcome: ["tooth discoloration", 'bad"] OR 1=1'], mechanisms: ["tannins"], factors: ["milk"], question: "Does it?" })!;
  assert.ok(terms.outcome.every((o) => /^[a-z0-9' -]+$/i.test(o)));
  const plan = planSearches(CLAIM, claimIdeas(CLAIM), terms, "full");
  const why = plan.map((p) => p.why).join("|");
  for (const w of ["Reviews", "no effect", "Cochrane", "trials", "MeSH", "Scientific names", "How it could work", "change the result"]) assert.match(why, new RegExp(w));
  assert.equal(new Set(plan.map((p) => p.term)).size, plan.length);
  assert.equal(cleanTerms({ exposure: [], outcome: ["x"] }), null);
});

test("the limits can be changed in Vercel, within safe bounds", () => {
  assert.deepEqual(limits(), { records: 500, searches: 16, read: 40 });
  process.env.RESEARCH_MAX_READ = "9999";
  try { assert.equal(limits().read, 60); } finally { delete process.env.RESEARCH_MAX_READ; }
});

test("a database that fails is reported as failed, never as finding nothing", async () => {
  const down = await research(CLAIM, fakeSearch({ esearch: async () => { throw new SearchError("rate_limited", "429"); } }), { ms: 500 });
  assert.equal(down.complete, false);
  const pm = down.databases.find((d) => d.name === "PubMed")!;
  assert.deepEqual([pm.status, pm.problem], ["failed", "rate_limited"]);
  assert.ok(down.queries.filter((q) => q.database === "PubMed").every((q) => q.found === null));
  // PubMed answered the searches but not the fetch: still not a finished search.
  const half = await research(CLAIM, fakeSearch({ esearch: async () => ({ count: 1, pmids: ["1"] }), efetch: async () => { throw new Error("down"); } }), { ms: 500 });
  assert.equal(half.complete, false);
  const epmc = await research(CLAIM, fakeSearch({ europepmc: async () => { throw new Error("503"); } }), { ms: 500 });
  assert.equal(epmc.complete, false);
  // The trial registry isn't needed for a rating, but its failure still shows.
  const trials = await research(CLAIM, fakeSearch({ trials: async () => { throw new Error("503"); } }), { ms: 500 });
  assert.equal(trials.complete, true);
  assert.equal(trials.databases.find((d) => d.name === "ClinicalTrials.gov")!.status, "failed");
  const empty = await research(CLAIM, fakeSearch(), { ms: 500 });
  assert.equal(empty.complete, true);
});

test("a database that never answers times out, and the others still count", async () => {
  const e = await research(CLAIM, fakeSearch({ medlineplus: () => new Promise(() => {}), esearch: async () => ({ count: 1, pmids: ["1"] }), efetch: async () => [rec("1")] }), { ms: 200 });
  assert.equal(e.databases.find((d) => d.name === "MedlinePlus")!.problem, "timeout");
  assert.equal(e.records.length, 1);
  assert.equal(failureOf(new Error("HTTP 400")), "bad_query");
});

test("the same paper is merged by its ids; a similar title alone never merges", () => {
  const records = [rec("1", { doi: "10.1/a", title: "Coffee and tooth colour change in healthy adults", firstAuthor: "Lee" })];
  const { fresh, duplicates } = newPapers([
    hit("PMC1", { doi: "10.1/a" }),
    hit("PMC2", { title: "Coffee and tooth colour change in healthy adults", firstAuthor: "Lee" }),
    hit("PPR3", { title: "Coffee and tooth colour change in healthy adults", firstAuthor: "Lee", preprint: true }),
    hit("PPR4", { title: "Coffee and tooth colour change in healthy adults", firstAuthor: "Khan", preprint: true }),
  ], records);
  assert.deepEqual(fresh.map((h) => h.id), ["PMC2", "PPR4"]);
  assert.equal(duplicates, 2);
});

test("screening says what each paper is and why it was left out", () => {
  const ideas = claimIdeas(CLAIM);
  const s = (title: string, abstract = "Coffee stained teeth.", over = {}) => screen({ title, abstract, kind: "Study", retracted: false, ...over }, CLAIM, ideas, null);
  assert.equal(s("Coffee stains on teeth").role, "direct");
  assert.match(s("Coffee stains on teeth", "").excluded!, /No abstract/);
  assert.match(s("Coffee stains on teeth", "x", { retracted: true }).excluded!, /Retracted/);
  assert.match(s("Coffee staining of teeth with composite resin").excluded!, /man-made material/);
  assert.match(s("Coffee and sleep", "Sleep got worse.").excluded!, /too little/);
  assert.ok(s("Coffee stains on teeth").relevance > s("A survey of drinks", "Coffee stained teeth.").relevance);
  // Opinions about vaccines rank under tests of them.
  const v = claimIdeas("Vaccines cause autism");
  const r = (title: string) => screen({ title, abstract: "Vaccines and autism.", kind: "Study", retracted: false }, "Vaccines cause autism", v, null).relevance;
  assert.ok(r("Vaccines and autism: a cohort") > r("Vaccine hesitancy in parents of children with autism"));
});

test("the record counts everything, reads the best, and keeps places for studies that found no effect", async () => {
  const ids = Array.from({ length: 80 }, (_, i) => String(i + 1));
  const e = await research(CLAIM, fakeSearch({
    esearch: async (_t, _n, from = 0) => ({ count: 80, pmids: from ? [] : ids }),
    efetch: async (list) => list.map((id) => (id === "80" ? rec(id, { title: "Drinks and enamel", abstract: "Coffee had no significant effect on tooth color." })
      : id === "5" ? rec(id, { publicationTypes: ["Retracted Publication"] }) : rec(id))),
    europepmc: async () => ({ count: 1, hits: [hit("PPR1", { source: "PPR", preprint: true, title: "Coffee stains teeth, a preprint" })] }),
  }), { ms: 1000 });
  assert.equal(e.records.length, 40);
  assert.ok(e.records.some((r) => r.pmid === "80"), "the no-effect study is read");
  assert.ok(!e.records.some((r) => r.pmid === "5"), "the retracted study is not");
  assert.equal(e.coverage.screened, 81);
  assert.equal(e.coverage.left_out.reduce((n, x) => n + x.count, 0), e.papers.filter((p) => p.excluded).length);
  assert.ok(e.coverage.duplicates > 0);
  // Preprints can be background for the summary, but never one of the rated records.
  assert.equal(e.others.length, 1);
  assert.equal(e.papers.find((p) => p.key === "epmc:PPR1")!.kind, "Preprint");
});

test("little found: papers on the outcome alone are read as background, never as tests of the claim", async () => {
  const e = await research("Do green tea bags help with dark eye circles?", fakeSearch({
    esearch: async (t) => (/green tea/.test(t) ? { count: 0, pmids: [] } : { count: 1, pmids: ["7"] }),
    efetch: async () => [rec("7", { title: "Treatments of periorbital hyperpigmentation", abstract: "Caffeine gel was tested." })],
  }), { ms: 1000 });
  assert.deepEqual(e.papers.map((p) => [p.pmid, p.role]), [["7", "context"]]);
});

test("the kind of paper comes from PubMed's label first, then plain signs in the abstract", () => {
  assert.equal(kindOf(["Meta-Analysis", "Review"], ""), "Meta-analysis");
  assert.equal(kindOf(["Randomized Controlled Trial"], "Concentrated sugars and incidence of prostate cancer in a prospective cohort. We followed men."), "Observational study");
  assert.equal(kindOf(["Randomized Controlled Trial"], "Honey for cough: a randomized trial. The cohort had 90 children."), "Randomized trial");
  assert.equal(kindOf([], "Bovine teeth were immersed in coffee."), "Lab study");
  assert.equal(kindOf([], "Mice drank coffee."), "Animal study");
  assert.equal(kindOf([], "A cross-sectional survey of adults."), "Observational study");
  assert.equal(kindOf([], "A trial.", true), "Preprint");
});

test("PubMed records keep their ids, notices and references", () => {
  const [r] = parsePubMedXml(`<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article><Journal><Title>J</Title><JournalIssue><PubDate><Year>2020</Year></PubDate></JournalIssue></Journal>
    <ArticleTitle>CO&#x2082; and <i>teeth</i></ArticleTitle><Abstract><AbstractText Label="METHODS" NlmCategory="METHODS">m</AbstractText><AbstractText Label="RESULTS" NlmCategory="RESULTS">r</AbstractText></Abstract>
    <PublicationTypeList><PublicationType>Journal Article</PublicationType></PublicationTypeList></Article>
    <CommentsCorrectionsList><CommentsCorrections RefType="ErratumIn"><RefSource>J 2021</RefSource></CommentsCorrections><CommentsCorrections RefType="RetractionIn"><RefSource>J 2022</RefSource><PMID>9</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation>
    <PubmedData><ArticleIdList><ArticleId IdType="doi">10.1000/ABC</ArticleId><ArticleId IdType="pmc">PMC5</ArticleId></ArticleIdList>
    <ReferenceList><Reference><ArticleIdList><ArticleId IdType="pubmed">77</ArticleId></ArticleIdList></Reference></ReferenceList></PubmedData></PubmedArticle></PubmedArticleSet>`);
  assert.equal(r.title, "CO₂ and teeth");
  assert.deepEqual([r.doi, r.pmcid, r.references, r.notice?.kind, r.notice?.pmid], ["10.1000/abc", "PMC5", ["77"], "retracted", "9"]);
  assert.equal(r.sections?.length, 2);
});

test("Crossref and OpenAlex answers are read safely", () => {
  assert.deepEqual(parseCrossref({ message: { title: ["T"], "updated-by": [{ type: "correction", DOI: "10.1234/c" }, { type: "retraction", DOI: "10.1234/r" }] } }).notice, { kind: "retracted", ref: "doi:10.1234/r" });
  assert.equal(parseCrossref({ message: { title: ["T"] } }).notice, undefined);
  assert.equal(parseCrossref(null).exists, false);
  assert.deepEqual(parseOpenAlex(null), []);
});

test("abstracts are read whole; a very long one loses its background, never its results", () => {
  const r = { abstract: "x".repeat(3900), sections: undefined };
  assert.equal(abstractFor(r).length, 3900);
  const long = { abstract: "y".repeat(9000), sections: [{ label: "BACKGROUND", text: "b".repeat(7000) }, { label: "RESULTS", text: `The result was 42.${"r".repeat(500)}` }, { label: "CONCLUSIONS", text: "It works." }] };
  const t = abstractFor(long);
  assert.ok(t.length <= MAX_ABSTRACT);
  assert.match(t, /The result was 42/);
  assert.match(t, /It works\./);
  assert.match(abstractFor({ abstract: "a", fullText: "RESULTS: more" }), /OPEN FULL TEXT: RESULTS: more/);
});

test("numbers must be in the source: rounding, number words and study counts are fine", () => {
  const src = "Among 1,204 adults, risk fell 29.8% (95% CI 12 to 40) over twelve weeks.";
  assert.deepEqual(strayNumbers("Risk fell about 30% in 1204 adults over 12 weeks.", src), []);
  assert.deepEqual(strayNumbers("3 trials found this.", src), []);
  assert.deepEqual(strayNumbers("Risk fell 55%.", src), ["55"]);
  assert.deepEqual(strayNumbers("Eating 5 a day helps.", src, "Eating 5 fruits a day helps"), []);
});

test("two-word names stay one idea, in both spellings and as one or many", () => {
  assert.deepEqual(claimIdeas("Air pollution causes kidney disease in children").map((i) => i[0]), ["air pollution", "kidney disease", "children"]);
  assert.ok(claimIdeas("Handwashing prevents diarrhea")[1].includes("diarrhoea"));
  assert.ok(claimIdeas("Peanuts in infancy prevent peanut allergy")[0].includes("peanut"));
  assert.ok(claimIdeas("Beta-carotene supplements prevent lung cancer")[0].includes("beta carotene"));
});
