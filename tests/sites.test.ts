import assert from "node:assert/strict";
import { test } from "node:test";
import { draftClaim, WOULD_CHANGE, type Draft } from "../api/_lib/agent.js";
import { AI_ANSWER_LABEL } from "../api/_lib/answer.js";
import { parseMedlinePlus } from "../api/_lib/medlineplus.js";
import { rate } from "../api/_lib/rubric.js";
import { HEALTH_SITES, htmlToText, makeFetchPages, makeFindSites, makeSiteSearch, pickQuotes, quoteOnPage, readPage, resolveLink, siteFor, type SitePage } from "../api/_lib/sites.js";
import type { GenFn } from "../api/_lib/gemini.js";
import { verifyDraft } from "../api/_lib/verify.js";
import { fakeAsk, RECORDS, SUPPORTING_NOTES } from "./helpers.js";

test("only https pages on the allow-list count as website sources", () => {
  assert.equal(siteFor("https://www.cdc.gov/flu/index.html")?.name, "CDC");
  assert.equal(siteFor("https://www.mayoclinic.org/x")?.name, "Mayo Clinic");
  assert.equal(siteFor("https://medlineplus.gov/vitaminc.html")?.via, "api");
  for (const bad of [
    "http://www.cdc.gov/flu",                 // not https
    "https://cdc.gov.evil.example/flu",       // look-alike host
    "https://notcdc.gov/flu",                 // different domain that ends the same way
    "https://www.cdc.gov:8443/flu",           // odd port
    "https://user:pw@www.cdc.gov/flu",        // hidden login
    "https://pubmed.ncbi.nlm.nih.gov/123/",   // studies come through PubMed itself
    "https://www.wikipedia.org/wiki/Flu",     // not on the list
    "not a url",
  ]) assert.equal(siteFor(bad), null, bad);
  // Every domain on the list is plain ASCII, so look-alike letters can't slip in.
  for (const s of HEALTH_SITES) assert.match(s.domain, /^[a-z0-9.-]+$/);
});

const html = (body: string) => `<!doctype html><html><head><title>T</title><style>p{color:red}</style><script>alert("x")</script></head>
<body><nav>Home | About | Donate</nav><main><h1>About Handwashing</h1><p>Washing hands with soap and water removes germs from hands.</p>
<p>Clean hands can stop germs from spreading from one person to another &amp; across an entire community.</p>${body}</main><footer>Page last reviewed</footer></body></html>`;

type Fake = { status?: number; type?: string; body?: string; url?: string; location?: string };
function fakeFetch(pages: Record<string, Fake>, log: string[] = []) {
  return (async (url: string) => {
    log.push(url);
    const p = pages[url];
    if (!p) throw new Error("network");
    const headers = new Headers({ "content-type": p.type ?? "text/html; charset=utf-8", ...(p.location ? { location: p.location } : {}) });
    const res = new Response(p.body ?? "", { status: p.status ?? 200, headers });
    Object.defineProperty(res, "url", { value: p.url ?? url });
    return res;
  }) as never;
}

test("a web page's text keeps the words and drops scripts, styles, menus and footers", () => {
  const t = htmlToText(html(""));
  assert.match(t, /Washing hands with soap and water removes germs from hands\./);
  assert.match(t, /one person to another & across/);
  for (const gone of ["alert", "color:red", "Donate", "last reviewed"]) assert.ok(!t.includes(gone), gone);
});

test("pages are read only from allowed sites, and a redirect off the list is refused", async () => {
  const long = "<p>" + "Hand hygiene matters for everyone at home and at school. ".repeat(5) + "</p>";
  const f = fakeFetch({
    "https://www.cdc.gov/clean-hands/": { body: html(long) },
    "https://www.cdc.gov/moved": { body: html(long), url: "https://evil.example/landing" },
    "https://www.cdc.gov/file.pdf": { body: "%PDF", type: "application/pdf" },
    "https://www.cdc.gov/missing": { status: 404 },
    "https://www.cdc.gov/hop": { status: 301, location: "/clean-hands/" },
    "https://www.cdc.gov/away": { status: 302, location: "https://evil.example/x" },
  });
  assert.match((await readPage("https://www.cdc.gov/clean-hands/", f))!, /removes germs/);
  assert.match((await readPage("https://www.cdc.gov/hop", f))!, /removes germs/);
  assert.equal(await readPage("https://www.cdc.gov/away", f), null);
  assert.equal(await readPage("https://www.cdc.gov/moved", f), null);
  assert.equal(await readPage("https://www.cdc.gov/file.pdf", f), null);
  assert.equal(await readPage("https://www.cdc.gov/missing", f), null);
  assert.equal(await readPage("https://blog.example.com/x", f), null);
  const got = await makeFetchPages(f)(["https://www.cdc.gov/clean-hands/", "https://www.cdc.gov/missing"]);
  assert.equal(got.cost_usd, 0);
  assert.ok(got.pages.get("https://www.cdc.gov/clean-hands/"));
  assert.equal(got.pages.get("https://www.cdc.gov/missing"), null);
});

test("quotes are whole sentences copied from the page, picked by the claim's words", () => {
  const text = htmlToText(html("<p>Our office is open on weekdays from nine to five for questions.</p>"));
  const q = pickQuotes(text, "Washing hands with soap removes germs");
  assert.ok(q.length >= 1);
  assert.equal(q[0], "Washing hands with soap and water removes germs from hands.");
  for (const x of q) assert.ok(quoteOnPage(x, text), x);
  assert.ok(!q.some((x) => x.includes("office")));
  assert.deepEqual(pickQuotes(text, "the of and"), []);
});

test("Google's redirect links are followed only to allowed sites", async () => {
  const f = fakeFetch({
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/a": { status: 302, location: "https://www.nhs.uk/live-well/hand-washing/" },
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/b": { status: 302, location: "https://evil.example/" },
  });
  assert.equal(await resolveLink("https://vertexaisearch.cloud.google.com/grounding-api-redirect/a", f), "https://www.nhs.uk/live-well/hand-washing/");
  assert.equal(await resolveLink("https://vertexaisearch.cloud.google.com/grounding-api-redirect/b", f), null);
  assert.equal(await resolveLink("https://example.com/redirect?to=cdc.gov", f), null);
  assert.equal(await resolveLink("https://www.cdc.gov/a#top", f), "https://www.cdc.gov/a");
});

test("the optional Google search keeps only allowed sites, and the quotes come from the page itself", async () => {
  const long = "<p>" + "Germs spread easily between people at school and at home. ".repeat(4) + "</p>";
  const f = fakeFetch({
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/a": { status: 302, location: "https://www.cdc.gov/clean-hands/" },
    "https://www.cdc.gov/clean-hands/": { body: html(long) },
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/b": { status: 302, location: "https://healthblog.example/soap" },
  });
  const prompts: string[] = [];
  const gen: GenFn = async (req) => {
    prompts.push(req.prompt);
    assert.equal(req.googleSearch, true);
    return {
      text: "The CDC page says washing hands removes germs. A wellness blog says soap cures colds.",
      finishReason: "STOP", blockReason: null,
      web: [
        { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/a", title: "cdc.gov", domain: "cdc.gov" },
        { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/b", title: "healthblog.example", domain: "healthblog.example" },
      ],
      usage: { input_tokens: 1000, output_tokens: 100 },
    };
  };
  const r = await makeSiteSearch(gen, f)("Washing hands with soap removes germs", ["handwashing"]);
  assert.deepEqual(r.pages.map((p) => [p.id, p.site, p.url]), [["S1", "CDC", "https://www.cdc.gov/clean-hands/"]]);
  assert.ok(r.pages[0].quotes.includes("Washing hands with soap and water removes germs from hands."));
  assert.ok(!r.pages[0].quotes.some((q) => q.includes("cures")), "the AI's own words never become quotes");
  assert.match(prompts[0], /site:cdc\.gov OR site:nih\.gov/);
  assert.ok(r.cost_usd > 0 && r.cost_usd < 0.001);
});

test("a quote matches its page despite spacing, case and a cut-off ending", () => {
  const page = "Key facts\n\nWashing your hands with SOAP and water removes germs, including those that cause diarrhea.";
  assert.equal(quoteOnPage("washing your hands with soap and water removes germs, including tho...", page), true);
  assert.equal(quoteOnPage("Washing your hands with bleach removes germs", page), false);
  assert.equal(quoteOnPage("germs", page), false); // too short to prove anything
});

test("MedlinePlus results are read from their XML, summary HTML turned into plain paragraphs", () => {
  const xml = `<?xml version="1.0"?><nlmSearchResult><term>vitamin c</term><count>1</count><list num="1">
    <document rank="0" url="https://medlineplus.gov/vitaminc.html">
      <content name="title"><span class="qt0">Vitamin</span> C</content>
      <content name="organizationName">National Library of Medicine</content>
      <content name="FullSummary">&lt;p&gt;Vitamin C is an antioxidant. It is important for your skin, bones, and connective tissue.&lt;/p&gt;&lt;p&gt;Vitamin C deficiency can lead to scurvy, which causes bleeding gums.&lt;/p&gt;</content>
    </document>
    <document rank="1" url="https://evil.example/x"><content name="title">Bad</content><content name="FullSummary">&lt;p&gt;Not a MedlinePlus page at all, so it is dropped.&lt;/p&gt;</content></document>
  </list></nlmSearchResult>`;
  const t = parseMedlinePlus(xml);
  assert.equal(t.length, 1);
  assert.equal(t[0].title, "Vitamin C");
  assert.deepEqual(t[0].summary, [
    "Vitamin C is an antioxidant. It is important for your skin, bones, and connective tissue.",
    "Vitamin C deficiency can lead to scurvy, which causes bleeding gums.",
  ]);
});

const mlp: SitePage = { id: "", url: "https://medlineplus.gov/handwashing.html", title: "Handwashing", site: "MedlinePlus", quotes: ["Handwashing is one of the best ways to protect yourself from getting sick."] };
const cdc: SitePage = { id: "", url: "https://www.cdc.gov/clean-hands/", title: "About Handwashing", site: "CDC", quotes: ["Washing hands with soap and water removes germs from hands."] };
const nhs: SitePage = { id: "", url: "https://www.nhs.uk/live-well/hand-washing/", title: "Hand washing", site: "NHS", quotes: ["Washing your hands properly is one of the most important things you can do to stop the spread of germs."] };

test("the free source comes first; the optional search can be switched off", async () => {
  const both = await makeFindSites({} as never, { medlineplus: async () => [mlp], webSearch: async () => ({ pages: [cdc, nhs], cost_usd: 0.012 }) })("c", ["hands"]);
  assert.deepEqual(both.pages.map((p) => `${p.id} ${p.site}`), ["S1 MedlinePlus", "S2 CDC", "S3 NHS"]);
  assert.equal(both.cost_usd, 0.012);
  const freeOnly = await makeFindSites({} as never, { medlineplus: async () => [mlp], webSearch: null })("c", ["hands"]);
  assert.deepEqual(freeOnly.pages.map((p) => p.site), ["MedlinePlus"]);
  assert.equal(freeOnly.cost_usd, 0);
  // A failing source doesn't stop the other one.
  const oneFails = await makeFindSites({} as never, { medlineplus: async () => { throw new Error("down"); }, webSearch: async () => ({ pages: [cdc], cost_usd: 0.01 }) })("c", ["hands"]);
  assert.deepEqual(oneFails.pages.map((p) => p.site), ["CDC"]);
});

test("health websites count in the rating, but never make it Strong on their own", () => {
  const site = (id: string, direction: "supports" | "contradicts") => ({ pmid: id, design: "health_site" as const, humans: true, sample_size: null, direction, relevant: true });
  assert.equal(rate([site("S1", "supports")]).rating, "unclear");                                     // one page isn't enough
  assert.equal(rate([site("S1", "supports"), site("S2", "supports"), site("S3", "supports")]).rating, "limited");
  assert.equal(rate([site("S1", "contradicts"), site("S2", "contradicts")]).rating, "contradicts");
  assert.match(rate([site("S1", "supports")]).trace[0], /^Website S1/);
});

const siteAnswers = {
  sort: { category: "general_health_claim" },
  words: { topic: ["handwashing"], outcome: ["illness"] },
  site_notes: { pages: [{ id: "S1", relevant: true, direction: "supports" }, { id: "S2", relevant: true, direction: "supports" }, { id: "S3", relevant: true, direction: "supports" }] },
  summary: {
    short: "Health agencies say washing hands helps stop germs spreading.",
    sentences: [{ text: "MedlinePlus calls handwashing one of the best ways to avoid getting sick.", pmids: [], sites: ["S1"] },
                { text: "The CDC and NHS say soap and water remove germs.", pmids: [], sites: ["S2", "S3"] }],
    limitations: [{ text: "These are summaries, not studies.", pmids: [], sites: ["S2"] }],
    would_change: "Studies finding no difference in illness.",
  },
};
const findSites = async () => ({ pages: [mlp, cdc, nhs].map((p, i) => ({ ...p, id: `S${i + 1}` })), cost_usd: 0.012 });

async function siteDraft(): Promise<Draft> {
  return draftClaim("Washing hands stops germs spreading", { ask: fakeAsk(siteAnswers), findEvidence: async () => [], findSites });
}

test("a claim with no studies can still be drafted from trusted websites, with their links", async () => {
  const d = await siteDraft();
  assert.equal(d.status, "ai_draft", JSON.stringify(d.problems));
  assert.equal(d.rating, "limited");
  assert.deepEqual(d.sources!.map((s) => [s.site_id, s.journal, s.url]), [
    ["S1", "MedlinePlus", mlp.url], ["S2", "CDC", cdc.url], ["S3", "NHS", nhs.url]]);
  assert.ok(d.cost_usd >= 0.012); // the search fee is counted
});

test("a summary citing a website that wasn't found is refused", async () => {
  const bad = { ...siteAnswers.summary, sentences: [{ text: "WHO agrees.", pmids: [], sites: ["S9"] }] };
  const d = await draftClaim("Washing hands stops germs spreading", { ask: fakeAsk({ ...siteAnswers, summary: [bad, bad] }), findEvidence: async () => [], findSites });
  assert.equal(d.status, "failed_validation");
  assert.ok(d.problems?.some((p) => p.includes("S9")));
});

test("website quotes are sent to the AI as tagged data", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  await draftClaim("Washing hands stops germs spreading", { ask: fakeAsk(siteAnswers, log), findEvidence: async () => [], findSites });
  const p = log.find((l) => l.step === "site_notes")!.prompt;
  assert.match(p, /<website>\nS2: CDC/);
});

const pageText: Record<string, string> = {
  [cdc.url]: "About handwashing. Washing hands with soap and water removes germs from hands. It helps prevent illness.",
  [nhs.url]: "Hand washing. Washing your hands properly is one of the most important things you can do to stop the spread of germs.",
};
const fetchPages = async (urls: string[]) => ({ pages: new Map(urls.map((u) => [u, pageText[u] ?? null])), cost_usd: 0.001 });
const refetchMedlinePlus = async () => "Handwashing is one of the best ways to protect yourself from getting sick.";
const agreeSites = {
  category: "general_health_claim", studies: [],
  websites: siteAnswers.site_notes.pages,
  sentences: [0, 1, 2, 3].map((index) => ({ index, verdict: "supported", reason: "ok" })),
  reads_as: "claim_holds", problems: [],
};

test("the checker re-opens every website page and passes only when the quote is still there", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const ok = await verifyDraft("Washing hands stops germs spreading", await siteDraft(), { ask: fakeAsk({ check_notes: agreeSites, check: agreeSites }, log), fetchPages, refetchMedlinePlus });
  assert.equal(ok.pass, true, ok.reasons.join("; "));
  assert.match(log[0].prompt, /<website>\nS2: CDC, "About Handwashing" \(https:\/\/www\.cdc\.gov\/clean-hands\/\)\nAbout handwashing/);

  const changed = await verifyDraft("Washing hands stops germs spreading", await siteDraft(), {
    ask: fakeAsk({ check_notes: agreeSites, check: agreeSites }), refetchMedlinePlus,
    fetchPages: async (urls) => ({ pages: new Map(urls.map((u) => [u, u === cdc.url ? "This page now says something else entirely about soap." : pageText[u]])), cost_usd: 0 }),
  });
  assert.equal(changed.pass, false);
  assert.ok(changed.reasons[0].includes("isn't on the page"));

  const gone = await verifyDraft("Washing hands stops germs spreading", await siteDraft(), { ask: fakeAsk({ check_notes: agreeSites, check: agreeSites }), fetchPages, refetchMedlinePlus: async () => null });
  assert.equal(gone.pass, false);
  assert.match(gone.reasons[0], /Couldn't re-open/);
});

test("a website link changed to one off the allow-list is refused before any AI call", async () => {
  const d = await siteDraft();
  d.sites = d.sites!.map((p) => (p.id === "S2" ? { ...p, url: "https://cdc.gov.evil.example/" } : p));
  d.sources = d.sources!.map((s) => (s.site_id === "S2" ? { ...s, url: "https://cdc.gov.evil.example/" } : s));
  let asked = false;
  const r = await verifyDraft("Washing hands stops germs spreading", d, { ask: (async () => { asked = true; }) as never, fetchPages, refetchMedlinePlus });
  assert.equal(r.pass, false);
  assert.equal(asked, false);
});

test("a website page counts only as far as both readers agree on it", async () => {
  // The second reader reads every page as against the claim: the readers disagree on every page, so
  // none counts either way, and the rating is Unclear instead of the first reader's Limited.
  const against = { category: "general_health_claim", studies: [], websites: siteAnswers.site_notes.pages.map((w) => ({ ...w, direction: "contradicts" })) };
  const d = await draftClaim("Washing hands stops germs spreading", { ask: fakeAsk({ ...siteAnswers, check_notes: against }), findEvidence: async () => [], findSites });
  assert.equal(d.first_rating, "limited");
  assert.equal(d.second_rating, "contradicts");
  assert.equal(d.rating, "unclear");
  // And a draft whose rating was changed afterwards doesn't pass the checker's code.
  const ok = await siteDraft();
  const r = await verifyDraft("Washing hands stops germs spreading", { ...ok, rating: "strong" }, { ask: fakeAsk({ check: agreeSites }), fetchPages, refetchMedlinePlus });
  assert.equal(r.pass, false);
  assert.ok(r.reasons.some((x) => x.includes("both readers' notes together give limited")), r.reasons.join("; "));
});

test("studies and websites together: both are listed and both are checked", async () => {
  const d = await draftClaim("Walking after meals lowers blood sugar", {
    ask: fakeAsk({ ...siteAnswers, notes: { studies: SUPPORTING_NOTES }, summary: {
      short: "Studies and health agencies agree.",
      sentences: [{ text: "A review found a benefit.", pmids: ["11111111"], sites: [] }, { text: "The CDC agrees.", pmids: [], sites: ["S2"] }],
      limitations: [{ text: "Short trials.", pmids: ["22222222"], sites: [] }], would_change: "x",
    } }),
    findEvidence: async () => RECORDS, findSites,
  });
  assert.equal(d.status, "ai_draft");
  assert.deepEqual(d.sources!.map((s) => s.pmid ?? s.site_id), ["11111111", "22222222", "S2"]);
  assert.deepEqual(d.sites!.map((p) => p.id), ["S2"]); // only pages a line cites
});

test("the AI writes nothing when no source speaks to the claim", async () => {
  const offTopic = { ...siteAnswers, site_notes: { pages: siteAnswers.site_notes.pages.map((p) => ({ ...p, relevant: false })) } };
  const d = await draftClaim("Washing hands stops germs spreading", { ask: fakeAsk(offTopic), findEvidence: async () => [], findSites });
  assert.equal(d.status, "no_evidence");
  assert.equal(d.sentences, undefined);
});

test("no published text is written by the AI without a source: the 'what would change this' line is fixed", async () => {
  const d = await siteDraft();
  assert.equal(d.would_change, WOULD_CHANGE);
});

test("the one-line summary is checked against the sources too", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const shortWrong = { ...agreeSites, sentences: [...agreeSites.sentences.slice(0, 3), { index: 3, verdict: "not_supported", reason: "adds a claim no source makes" }] };
  const r = await verifyDraft("Washing hands stops germs spreading", await siteDraft(), { ask: fakeAsk({ check: shortWrong }, log), fetchPages, refetchMedlinePlus });
  assert.equal(r.pass, false);
  assert.ok(r.reasons.some((x) => x.startsWith("The one-line summary is not supported")), r.reasons.join("; "));
  const sentencesCall = log.find((l) => l.step === "check")!;
  assert.match(sentencesCall.prompt, /3\. \(one-line summary\) Health agencies say washing hands helps stop germs spreading\. \[cites: S1, S2, S3\]/);
  assert.match(sentencesCall.prompt, /general knowledge is "not_supported"/);
  // The checker's notes are made while drafting, before any sentence is written.
  const draftLog: typeof log = [];
  await draftClaim("Washing hands stops germs spreading", { ask: fakeAsk(siteAnswers, draftLog), findEvidence: async () => [], findSites });
  const steps = draftLog.map((l) => l.step);
  assert.ok(steps.indexOf("check_notes") < steps.indexOf("summary"));
});

test("published AI claims and answers carry the label Summarized by AI", () => {
  assert.equal(AI_ANSWER_LABEL, "Summarized by AI");
});
