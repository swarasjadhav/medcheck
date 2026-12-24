// The trusted-website search, the friendly claim check and the AI guide's voice.
// No network calls, no AI calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSENT_VERSION } from "../api/_lib/answer.js";
import { checkDigest, NOT_HEALTH, runDigest, type DigestDeps } from "../api/_lib/digest.js";
import { capSources, collectSources, type QuickDeps, type SourceItem } from "../api/_lib/quicklinks.js";
import { findTrustedPages, makeBraveSearch, makeTavilySearch, parseBrave, parseTavily, relevantText, resetWebPause, SEARCH_SITES, trustedHits, webQuery, type WebHit } from "../api/_lib/websearch.js";
import { gate } from "../api/_lib/safety.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";
import { fakeAsk } from "./helpers.js";

const { claimProblem } = (await import("../src/lib/claim-check.js")) as { claimProblem: (s: string) => { kind: string; message: string } | null };
const { isTrustedLink } = (await import("../src/lib/trusted-sites.js")) as { isTrustedLink: (s: string) => boolean };
const { ASSISTANT_NAME } = (await import("../src/lib/assistant.js")) as { ASSISTANT_NAME: string };

const PAGE = "Skip to content.\nGreen tea and your skin.\nSome people put cold green tea bags on their eyes to reduce dark circles and puffiness under the eyes. " +
  "The cold and the caffeine may shrink blood vessels for a short time. There is little research on tea bags for dark circles. " +
  "Our clinic is open Monday to Friday and parking is free for every visitor.";

test("only links on the trusted list are kept, each once", () => {
  const hits: WebHit[] = [
    { title: "Dark circles", url: "https://www.mayoclinic.org/dark-circles#causes", description: "" },
    { title: "Dark circles again", url: "https://www.mayoclinic.org/dark-circles", description: "" },
    { title: "Blog", url: "https://www.healthline.com/dark-circles", description: "" },
    { title: "Fake", url: "https://mayoclinic.org.evil.com/x", description: "" },
    { title: "Login", url: "https://user:pw@cdc.gov/x", description: "" },
  ];
  assert.deepEqual(trustedHits(hits).map((h) => h.url), ["https://www.mayoclinic.org/dark-circles"]);
});

test("Brave's answer is read safely, and no key means no search", () => {
  assert.deepEqual(parseBrave({ web: { results: [{ title: "<strong>Tea</strong> bags", url: "https://nhs.uk/a", description: "x" }, { url: 5 }] } }),
    [{ title: "Tea bags", url: "https://nhs.uk/a", description: "x" }]);
  assert.deepEqual(parseBrave(null), []);
  assert.equal(makeBraveSearch(null), null);
});

test("the web search words come from the person's own words", () => {
  assert.equal(webQuery(["green", "tea", "dark", "circles", "bad;drop"], true), "green tea dark circles");
  assert.equal(webQuery(["sugar", "health"], false), "sugar health");
  assert.equal(webQuery(["coffee", "teeth"], false), "coffee teeth health");
  assert.ok(SEARCH_SITES.includes("mayoclinic.org") && !SEARCH_SITES.includes("medlineplus.gov"));
});

test("Tavily: free plan, limited to the trusted sites, and when the free searches run out it stops asking for an hour", async () => {
  resetWebPause();
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  let status = 200;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ results: [{ title: " Dark  circles ", url: "https://www.nhs.uk/x", content: "c" }] }), { status });
  }) as never;
  let t = 0;
  const search = makeTavilySearch("tvly-test", fetchImpl, () => t)!;
  assert.deepEqual(await search("dark circles", 20, ["nhs.uk"]), [{ title: "Dark circles", url: "https://www.nhs.uk/x", description: "c" }]);
  assert.equal(sent[0].url, "https://api.tavily.com/search");
  assert.deepEqual(sent[0].body.include_domains, ["nhs.uk"]);
  assert.equal(sent[0].body.search_depth, "basic");
  status = 432; // Tavily: plan limit reached
  assert.deepEqual(await search("dark circles", 20), []);
  status = 200;
  assert.deepEqual(await search("dark circles", 20), []);
  assert.equal(sent.length, 2);
  t += 3_600_001;
  assert.equal((await search("dark circles", 20)).length, 1);
  assert.deepEqual(parseTavily({ results: [{ url: 1 }] }), []);
  assert.equal(makeTavilySearch(null), null);
  resetWebPause();
});

test("the AI reads only the page's own sentences that are about the claim", () => {
  const t = relevantText(PAGE, "Do green tea bags help dark circles");
  assert.ok(t.includes("cold green tea bags"));
  assert.ok(!t.includes("parking"));
  assert.ok(PAGE.replace(/\n/g, " ").includes(t.split(". ")[0]));
  assert.equal(relevantText("Nothing about it here at all, just opening hours and parking.", "green tea dark circles"), "");
});

test("trusted pages: a wider search only when the limited one finds nothing, and every page is read by our code", async () => {
  const queries: string[] = [];
  const search = async (q: string, _n: number, domains?: string[]) => {
    queries.push(q);
    return domains?.length ? [] : [{ title: "Dark circles under eyes", url: "https://www.mayoclinic.org/dark-circles", description: "" }, { title: "x", url: "https://example.com/x", description: "" }];
  };
  const pages = await findTrustedPages("Do green tea bags help dark circles", ["green", "tea", "bags", "dark", "circles"], { search, read: async () => PAGE });
  assert.equal(queries.length, 2);
  assert.deepEqual(pages.map((p) => [p.site, p.title]), [["Mayo Clinic", "Dark circles under eyes"]]);
});

const rec = (pmid: string, title: string): PubMedRecord => ({ pmid, title, abstract: `${title} abstract.`, journal: "J", year: "2020", publicationTypes: ["Journal Article"], meshTerms: [] } as unknown as PubMedRecord);

test("trusted websites are searched every time, alongside the databases, and their pages are never cut", async () => {
  let webCalls = 0;
  const web = async () => { webCalls++; return [{ title: "Tea bags for eyes", url: "https://www.nhs.uk/tea", site: "NHS", text: "Cold tea bags can ease puffy eyes." }]; };
  const thin: QuickDeps = { esearch: async () => ({ count: 0, pmids: [] }), efetch: async () => [], medlineplus: async () => [], web };
  const list = await collectSources("Do green tea bags help dark circles", thin, 1000);
  assert.deepEqual(list.map((s) => [s.id, s.source, s.detail]), [["R1", "Health website", "NHS"]]);

  // Plenty of studies (they may all be off-topic): the websites are still searched and kept.
  const many = Array.from({ length: 30 }, (_, i) => String(100 + i));
  const rich: QuickDeps = { esearch: async () => ({ count: 30, pmids: many }), efetch: async (ids) => ids.map((id) => rec(id, "Green tea and dark circles")), medlineplus: async () => [], web };
  webCalls = 0;
  const all = await collectSources("Do green tea bags help dark circles", rich, 1000);
  assert.equal(webCalls, 1);
  assert.ok(all.length > 5);
  assert.equal(all[all.length - 1].source, "Health website");
});

test("everyday words are swapped for the words research papers use", async () => {
  const { quickWords } = await import("../api/_lib/quicklinks.js");
  assert.deepEqual(quickWords("Is sugar bad for kids' behavior?"), ["sugar", "children", "behavior"]);
  assert.deepEqual(quickWords("do veggies help teens with pimples"), ["vegetables", "adolescents", "acne"]);
});

test("the message names only the places really searched", async () => {
  const { nothingFound, nothingRelevant } = await import("../api/_lib/digest.js");
  assert.doesNotMatch(nothingFound(false), /websites/);
  assert.match(nothingFound(true), /ClinicalTrials\.gov and trusted health websites/);
  assert.match(nothingRelevant(12, true), /^I found 12 results in .*trusted health websites, but none/);
});

test("the web search is given the person's whole question", () => {
  assert.equal(webQuery(["sugar", "children", "behavior"], true, "Is sugar bad for kids' behavior?"), "Is sugar bad for kids' behavior?");
});

test("the AI reads at most 24 sources, the closest matches", () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ title: i < 5 ? "unrelated" : "coffee teeth stain" }));
  const kept = capSources(list, ["coffee", "teeth", "stain"]);
  assert.equal(kept.length, 24);
  assert.ok(kept.every((x) => x.title !== "unrelated"));
});

test("links shown in the app: research databases and trusted sites only", () => {
  for (const u of ["https://pubmed.ncbi.nlm.nih.gov/1/", "https://europepmc.org/article/MED/1", "https://clinicaltrials.gov/study/NCT1", "https://medlineplus.gov/a.html", "https://www.cdc.gov/x", "https://health.harvard.edu/x"]) {
    assert.equal(isTrustedLink(u), true, u);
  }
  for (const u of ["http://www.cdc.gov/x", "https://healthline.com/x", "https://cdc.gov.evil.com/x", "javascript:alert(1)", "https://www.harvard.edu/x"]) {
    assert.equal(isTrustedLink(u), false, u);
  }
});

test("not a proper claim: a friendly nudge with an example from their own words", () => {
  assert.match(claimProblem("sugar")!.message, /What have you heard about sugar\? .*"Is sugar bad for you\?"/);
  assert.match(claimProblem("vegetables")!.message, /"Are vegetables bad for you\?"/);
  assert.match(claimProblem("asdfgh jkl")!.message, /couldn't quite read/);
  assert.match(claimProblem("what is melatonin")!.message, /About melatonin, you could ask/);
  assert.match(claimProblem("tell me about vitamin c")!.message, /vitamin c/);
  assert.ok(claimProblem("?"));
  for (const ok of ["Does sugar make kids hyperactive?", "is sugar bad for you", "Does MSG cause headaches", "What are the benefits of green tea for skin", "strengths training builds bone"]) {
    assert.equal(claimProblem(ok), null, ok);
  }
  const g = gate("what is melatonin");
  assert.equal(g.ok, false);
  assert.match(g.ok ? "" : g.message, new RegExp(ASSISTANT_NAME));
});

const items: SourceItem[] = [{ id: "R1", title: "Sugar and health", url: "https://pubmed.ncbi.nlm.nih.gov/1/", source: "PubMed", text: "x" }];
const base = { sources: [{ id: "R1", relation: "direct", finding: "mixed", summary: "Sugar was linked to cavities." }], overall: [{ text: "Sugar is linked to cavities.", ids: ["R1"] }] };

test("the guide's friendly first line and a clearer way to ask are kept only when safe", () => {
  const d = checkDigest(items, { ...base, claim_check: "vague", better_claim: "Does sugar cause cavities?", intro: "Ooh, good one! Lots of people wonder about this." } as never);
  assert.equal(d.intro, "Ooh, good one! Lots of people wonder about this.");
  assert.equal(d.better_claim, "Does sugar cause cavities?");
  const bad = checkDigest(items, { ...base, claim_check: "vague", better_claim: "Should I stop taking my insulin?", intro: "Take 200 mg a day!" } as never);
  assert.equal(bad.intro, null);
  assert.equal(bad.better_claim, null);
  const clear = checkDigest(items, { ...base, claim_check: "clear", better_claim: "Does sugar cause cavities?", intro: "" } as never);
  assert.equal(clear.better_claim, null);
});

function deps(answer: unknown): DigestDeps {
  return {
    enabled: async () => true, userId: "u1", isBlocked: async () => false, consentVersion: async () => CONSENT_VERSION,
    collect: async () => items, budgetOk: async () => true, ask: fakeAsk({ digest: answer }), cost: () => 0, addSpend: async () => {},
  };
}

test("not about health: the guide says so kindly instead of showing unrelated research", async () => {
  const r = await runDigest("my cat likes the red sofa", deps({ sources: [], overall: [], claim_check: "not_health", better_claim: "", intro: "" }));
  assert.equal(r.body.status, "not_a_claim");
  assert.equal(r.body.message, NOT_HEALTH);
});

test("the guide has a name and the AI speaks as it", async () => {
  const log: { step: string; prompt: string; system: string }[] = [];
  const d = deps({ ...base, claim_check: "clear", better_claim: "", intro: "Great question!" });
  d.ask = fakeAsk({ digest: { ...base, claim_check: "clear", better_claim: "", intro: "Great question!" } }, log);
  const r = await runDigest("Is sugar bad for your teeth", d);
  assert.equal(r.body.status, "digest");
  assert.equal(r.body.intro, "Great question!");
  assert.ok(log[0].system.includes(`You are ${ASSISTANT_NAME}`));
});
