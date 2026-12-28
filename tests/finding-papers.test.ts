// How the search finds papers that use other words than the claim. No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { claimIdeas, otherPatients, withHeadings } from "../api/_lib/concepts.js";
import { _setEuropePmcFetch, fetchFullText } from "../api/_lib/europepmc.js";
import { _setTestHooks, parseHeadings, parsePubMedXml, parseSimilar, type PubMedRecord } from "../api/_lib/pubmed.js";
import { kindOf, planSearches, research, screen } from "../api/_lib/research.js";
import { fakeSearch } from "./helpers.js";

const paper = (pmid: string, title: string, abstract = "We measured it in 40 adults.", over: Partial<PubMedRecord> = {}): PubMedRecord =>
  ({ pmid, title, journal: "J", year: 2020, publicationTypes: [], abstract, ...over });
const has = (claim: string, name: string) => claimIdeas(claim).some((names) => names.includes(name));

test("everyday names bring in the names papers use", () => {
  assert.ok(has("Tylenol fixes back pain", "acetaminophen"));
  assert.ok(has("Does flossing prevent gum disease?", "periodontitis"));
  assert.ok(has("Does vitamin D prevent broken bones?", "fractures"));
  assert.ok(has("Does intermittent fasting extend human lifespan?", "longevity"));
  assert.ok(has("Does sparkling water weaken enamel?", "carbonated beverages"));
  assert.deepEqual(claimIdeas("Garlic wards off colds").map((i) => i[0]), ["garlic", "colds"]);
  assert.deepEqual(claimIdeas("Walking 10,000 steps a day is healthy").map((i) => i[0]), ["walking", "steps a day"]);
});

test("PubMed's answer gives the subject heading for each word, and an error is never 'no heading'", () => {
  const body = { esearchresult: { translationset: [
    { from: "tiredness", to: '"fatigue"[MeSH Terms] OR "fatigue"[All Fields] OR "tiredness"[All Fields]' }, { from: "skipping", to: '"skipping"[All Fields]' }] } };
  assert.deepEqual(parseHeadings(body), [{ from: "tiredness", headings: ["fatigue"] }]);
  assert.throws(() => parseHeadings({ error: "API rate limit exceeded" }));
});

test("headings join the idea they match; a wider one only makes background", () => {
  const v = withHeadings([["iron"], ["tiredness"]], [{ from: "iron", headings: ["iron"] }, { from: "tiredness", headings: ["fatigue"] }]);
  assert.ok(v.ideas[1].includes("fatigue"));
  assert.deepEqual(v.loose, []);
  const w = withHeadings([["raw milk"], ["asthma"]], [{ from: "milk", headings: ["milk"] }, { from: "asthma", headings: ["asthma"] }]);
  assert.deepEqual(w.wider[0], ["milk"]);
  assert.ok(!w.ideas[0].includes("milk"));
  const s = screen({ title: "Milk and asthma", abstract: "Children drank milk.", kind: "Study", retracted: false }, "Raw milk prevents asthma", w.ideas, null, 1, { vocabulary: w });
  assert.equal(s.role, "context");
});

test("words PubMed has no heading for, and comparisons, can be left out, but two ideas always stay", () => {
  const claim = "Skipping breakfast causes weight gain", ideas = claimIdeas(claim);
  const v = withHeadings(ideas, [{ from: "breakfast", headings: ["breakfast"] }, { from: "weight gain", headings: ["weight gain"] }], claim);
  assert.deepEqual(v.loose.map((i) => ideas[i][0]), ["skipping"]);
  const s = screen({ title: "Effect of breakfast on weight gain", abstract: "Breakfast and weight gain.", kind: "Study", retracted: false }, claim, v.ideas, null, 1, { vocabulary: v });
  assert.equal(s.role, "context");
  const c = "Loneliness raises the risk of early death as much as smoking";
  assert.deepEqual(withHeadings(claimIdeas(c), null, c).loose, [2]);
  assert.deepEqual(withHeadings([["zzz"], ["qqq"]], []).loose, []);
  // Without an answer from PubMed nothing is dropped.
  assert.deepEqual(withHeadings(ideas, null, claim).loose, []);
});

test("the plan searches by subject heading when there are any", () => {
  const v = withHeadings([["iron"], ["tiredness"]], [{ from: "tiredness", headings: ["fatigue"] }]);
  assert.ok(planSearches("Iron reduces tiredness", v.ideas, null, "full", v).some((p) => p.term.includes('"fatigue"[mh]')));
});

test("a paper's subject headings count like its abstract", () => {
  const p = { title: "A trial in women", abstract: "Ferritin rose.", kind: "Study" as const, retracted: false };
  const ideas = [["iron"], ["fatigue"]];
  assert.equal(screen(p, "Iron reduces fatigue", ideas, null).role, "off");
  assert.equal(screen({ ...p, headings: ["iron", "fatigue"] }, "Iron reduces fatigue", ideas, null).role, "direct");
});

test("a title about patients is told apart from one about preventing the illness", () => {
  for (const t of ["Coffee in cancer patients", "Exercise in adults undergoing dialysis", "Yoga for breast cancer survivors"]) assert.ok(otherPatients(t, "x"), t);
  for (const t of ["Nuts and risk of heart disease, total cancer and death", "Ginkgo for prevention of dementia"]) assert.ok(!otherPatients(t, "x"), t);
});

test("things that only share a word, and animals, aren't taken for tests of the claim", () => {
  const claim = "Does creatine damage healthy kidneys?", ideas = claimIdeas(claim);
  const role = (title: string, abstract: string, kind: "Study" | "Animal study" = "Study") => screen({ title, abstract, kind, retracted: false }, claim, ideas, null).role;
  assert.equal(role("Creatine and kidney damage", "Creatine did not damage kidneys."), "direct");
  assert.equal(role("Serum creatine kinase and renal damage", "Creatine kinase rose."), "off");
  assert.equal(role("Creatine and kidney damage", "Creatine in worms.", "Animal study"), "context");
  assert.equal(kindOf([], "Fasting extended the lifespan of C. elegans."), "Animal study");
  assert.ok(!ideas.flat().includes("microhardness"));
  assert.ok(claimIdeas("Does soda damage teeth?").flat().includes("microhardness"));
  assert.ok(!claimIdeas("Vitamin C prevents colds").flat().includes("cold"));
});

test("full text comes from PubMed Central, then from Europe PMC's copy, and is null when neither has it", async () => {
  const body = `<article><body><sec><title>Conclusion</title><p>Honey eased cough at night in most of the children studied.</p></sec></body></article>`;
  const from = async (pmc: string, europe: string) => {
    _setTestHooks({ fetch: async () => new Response(pmc), sleep: async () => {} });
    _setEuropePmcFetch(async () => new Response(europe, { status: europe ? 200 : 404 }));
    return fetchFullText("PMC1");
  };
  assert.match((await from(body, ""))!, /^CONCLUSION: Honey eased/);
  assert.match((await from("<article><front/></article>", body))!, /Honey eased/);
  assert.equal(await from("<article><front/></article>", ""), null);
});

test("similar papers are interleaved, without the ones asked about", () => {
  const links = (ids: string[]) => [{ linkname: "pubmed_pubmed", links: ids.map((id) => ({ id, score: 1 })) }];
  assert.deepEqual(parseSimilar({ linksets: [{ ids: ["1"], linksetdbs: links(["1", "2", "5"]) }, { ids: ["3"], linksetdbs: links(["4", "2"]) }] }, 10), ["2", "4", "5"]);
  assert.throws(() => parseSimilar({ error: "x" }, 10));
});

test("a similar paper the searches missed is fetched, screened and read; if that step fails the search still counts", async () => {
  const deps = (similar: () => Promise<string[]>) => fakeSearch({
    headings: async () => [], similar,
    esearch: async () => ({ count: 1, pmids: ["1"] }),
    efetch: async (ids) => ids.map((id) => (id === "1" ? paper("1", "Honey and cough") : paper(id, "Honey for cough at night"))),
  });
  const e = await research("Honey calms a cough", deps(async () => ["2"]), { ms: 2000 });
  assert.ok(e.papers.find((p) => p.pmid === "2")?.read);
  const down = await research("Honey calms a cough", deps(async () => { throw new Error("503"); }), { ms: 2000 });
  assert.equal(down.complete, true);
  assert.equal(down.databases.find((d) => d.name === "PubMed")!.status, "partial");
});

test("being cited a lot earns a place among the papers read, and the record says when a search was cut off", async () => {
  const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
  const e = await research("Honey calms a cough", fakeSearch({
    esearch: async (_t, _n, from = 0) => ({ count: 900, pmids: from ? [] : ids }),
    efetch: async (list) => list.map((id) => (id === "60" ? paper(id, "Honey at night", "Honey eased cough.") : paper(id, "Honey and cough", "Honey and cough.", { publicationTypes: ["Randomized Controlled Trial"] }))),
    citations: async () => new Map([["60", 5000]]),
  }), { ms: 2000 });
  assert.ok(e.papers.find((p) => p.pmid === "60")!.read);
  assert.equal(e.databases.find((d) => d.name === "PubMed")!.cut_off, true);
  assert.equal(e.queries.find((q) => q.matched)!.matched, 900);
});

test("PubMed records keep their subject headings and trial numbers", () => {
  const [r] = parsePubMedXml(`<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article><ArticleTitle>T</ArticleTitle><Abstract><AbstractText>Registered as NCT01234567.</AbstractText></Abstract>
    <DataBankList><DataBank><DataBankName>ISRCTN</DataBankName><AccessionNumberList><AccessionNumber>ISRCTN12345678</AccessionNumber></AccessionNumberList></DataBank></DataBankList></Article>
    <MeshHeadingList><MeshHeading><DescriptorName UI="D1">Fatigue</DescriptorName></MeshHeading></MeshHeadingList></MedlineCitation></PubmedArticle></PubmedArticleSet>`);
  assert.deepEqual([r.headings, r.registered], [["fatigue"], ["ISRCTN12345678", "NCT01234567"]]);
});
