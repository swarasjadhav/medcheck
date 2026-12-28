import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugify } from "../api/_lib/drafts.js";
import { parsePath, pathFor } from "../src/routes.js";
import { parseAppLink } from "../src/lib/deep-link.js";
import { withSearch } from "../src/lib/recent-searches.js";
import { isLink, tidyPaste } from "../src/lib/search-input.js";
import { evidenceChanges, loadHistory, newestClaims, newestStudies, ratingCounts } from "../src/lib/radar.js";
import { topLinks } from "../src/lib/research-view.js";
import { categoriesOf, groupByCategory } from "../src/lib/categories.js";
import { feedSlides } from "../src/lib/feed.js";
import { provenance } from "../src/lib/provenance.js";
import { studyKinds } from "../src/lib/study-kinds.js";
import { TOPICS } from "../src/topics-data.js";

test("Feed is the home page, and addresses from earlier designs still work", () => {
  assert.equal(pathFor("feed"), "/");
  for (const [path, screen] of [["/", "feed"], ["/check", "check"], ["/ask", "ask"], ["/quiz", "quiz"], ["/saved", "saved"], ["/library", "saved"], ["/discover", "feed"], ["/radar", "radar"], ["/nope", "feed"]]) {
    assert.equal(parsePath(path).screen, screen, path);
  }
  assert.equal(parseAppLink("medcheck://check?q=coffee")?.screen, "check");
  assert.equal(parseAppLink("medcheck://")?.screen ?? "feed", "feed");
});

test("every built-in claim lands in a topic, and a topic's name fits its claims", () => {
  for (const t of TOPICS) assert.ok(categoriesOf(t).length > 0, t.claim);
  assert.deepEqual(categoriesOf({ claim: "The MMR vaccine causes autism" }), ["medicine"]);
  assert.deepEqual(categoriesOf({ claim: "Eating carrots dramatically improves your night vision" }), ["food", "eyes"]);
  assert.deepEqual(categoriesOf({ claim: "Coffee stains your teeth" }), ["drinks", "teeth"]);
  // Other wordings count only when the claim's own words match nothing.
  assert.deepEqual(categoriesOf({ claim: "Coffee stunts your growth", aliases: ["is coffee bad for your sleep"] }), ["drinks", "body"]);
  assert.deepEqual(categoriesOf({ claim: "A new claim", aliases: ["does it help you sleep"] }), ["sleep"]);
  assert.deepEqual(groupByCategory([{ id: "x", claim: "Nothing we know" }]), []);
});

test("claims are filed by what they're about, not by a stray word", () => {
  const cases: [string, string[]][] = [
    ["Vaping helps people quit smoking", ["smoking"]],
    ["Flossing prevents gum disease", ["teeth"]],
    ["Handwriting notes helps you remember more than typing", ["mind"]],
    ["Wearing a bike helmet prevents serious head injuries", ["body"]],
    ["Washing your hands with soap prevents illness", ["colds"]],
    ["Drinking cranberry juice prevents urinary tract infections", ["drinks", "body"]],
    ["The flu shot gives you the flu", ["medicine", "colds"]],
    ["Exercise helps you sleep better", ["fitness", "sleep"]],
    // These are filed by hand, because their words point somewhere else.
    ["Tea tree oil helps clear acne", ["beauty"]],
    ["Fluoride in water prevents cavities", ["teeth"]],
    ["Sleeping in contact lenses can cause eye infections", ["eyes"]],
    ["Rinsing your nose with salt water helps a cold", ["colds"]],
  ];
  for (const [claim, topics] of cases) assert.deepEqual(categoriesOf({ id: slugify(claim), claim }), topics, claim);
});

test("every claim says who stands behind it, and AI is always named", () => {
  assert.equal(provenance({ checkedBy: "ai_checker", aiAssisted: true }).kind, "ai");
  assert.match(provenance({ checkedBy: "team", aiAssisted: true }).short, /AI/);
  assert.equal(provenance({ checkedBy: "team" }).label, "Reviewed by the MedCheck student team");
});

test("the studies behind a rating are counted by kind, and unknown kinds are left out", () => {
  const kinds = studyKinds([{ type: "Randomized trial" }, { type: "Randomized trial" }, { type: "Meta-analysis" }, {}, { type: "Blog" }]);
  assert.deepEqual(kinds.map((k) => [k.count, k.name]), [[1, "meta-analysis"], [2, "randomized trials"]]);
});

test("recent searches keep the finished search, not each step of typing it", () => {
  let list = withSearch([], "does coffee", "1");
  list = withSearch(list, "does coffee stain teeth", "2");
  assert.deepEqual(list.map((s: { text: string }) => s.text), ["does coffee stain teeth"]);
  list = withSearch(list, "vitamin c", "3");
  list = withSearch(list, "Does coffee stain teeth", "4");
  assert.deepEqual(list.map((s: { text: string }) => s.text), ["Does coffee stain teeth", "vitamin c"]);
  assert.equal(withSearch(list, "ab"), list);
});

test("pasted posts become one searchable line, and a bare link is spotted", () => {
  assert.equal(tidyPaste("  Garlic\n\ncures   colds "), "Garlic cures colds");
  assert.equal(tidyPaste("x".repeat(500)).length, 200);
  assert.equal(isLink("https://www.tiktok.com/@a/video/1"), true);
  assert.equal(isLink("is https://example.com right about garlic"), false);
});

const claims = [
  { id: "a", verdict: "strong", publishedAt: "2026-12-11T00:00:00Z", sources: [{ pmid: "10", year: 2026, url: "u" }, { pmid: "11", year: 2025, url: "u" }] },
  { id: "b", verdict: "unclear", publishedAt: "2026-12-14T00:00:00Z", sources: [{ pmid: "12", year: 2026, url: "u" }, { pmid: "10", year: 2026, url: "u" }] },
  { id: "c", verdict: "unclear", sources: [{ year: 2026, url: "u" }] },
];

test("Radar lists the newest claims and studies, one study per claim", () => {
  assert.deepEqual(newestClaims(claims).map((x: { topic: { id: string } }) => x.topic.id), ["b", "a"]);
  assert.deepEqual(newestStudies(claims).map((x) => [x.topic.id, x.source.pmid]), [["b", "12"], ["a", "10"]]);
  assert.equal(ratingCounts(TOPICS).reduce((n, c) => n + c.count, 0), TOPICS.length);
});

test("Radar shows only recorded changes to claims that are still published", () => {
  const rows = [
    { claim_id: "a", kind: "updated", old_verdict: "limited", new_verdict: "strong", created_at: "2026-12-20T00:00:00Z" },
    { claim_id: "b", kind: "updated", old_verdict: "unclear", new_verdict: "unclear", created_at: "2026-12-21T00:00:00Z" },
    { claim_id: "a", kind: "published", new_verdict: "limited", created_at: "2026-12-11T00:00:00Z" },
    { claim_id: "gone", kind: "updated", old_verdict: "limited", new_verdict: "strong", created_at: "2026-12-22T00:00:00Z" },
  ];
  assert.deepEqual(evidenceChanges(rows, claims).map((c: { topic: { id: string }; changed: boolean }) => [c.topic.id, c.changed]), [["b", false], ["a", true]]);
});

test("a missing history table means no changes, but a failed request is reported", async () => {
  const client = (error: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq", "order"]) q[m] = () => q;
    q.limit = async () => ({ data: null, error });
    return q as never;
  };
  assert.deepEqual(await loadHistory(client({ code: "PGRST205" })), []);
  await assert.rejects(loadHistory(client({ code: "", message: "Failed to fetch" })), /Couldn't load/);
});

test("a search shows a few links first: two health pages, then studies, and trials last", () => {
  const link = (source: string, i: number) => ({ source, url: `${source}-${i}`, title: "t" });
  const links = [1, 2, 3].flatMap((i) => ["ClinicalTrials.gov", "PubMed", "MedlinePlus"].map((s) => link(s, i)));
  assert.deepEqual(topLinks(links).map((l) => l.url), ["MedlinePlus-1", "MedlinePlus-2", "PubMed-1", "PubMed-2", "PubMed-3"]);
  assert.deepEqual(topLinks([link("ClinicalTrials.gov", 1)]).map((l) => l.source), ["ClinicalTrials.gov"]);
  assert.deepEqual(topLinks([]), []);
});

test("the welcome tour shows real claims with the ratings we give them", () => {
  const source = readFileSync("src/Welcome.jsx", "utf8");
  const shown = [...source.matchAll(/id: "([\w-]+)", (?:text|question): "[^"]+", level: "(\w+)"/g)];
  assert.equal(shown.length, 4);
  for (const [, id, level] of shown) assert.equal(TOPICS.find((t) => t.id === id)?.verdict, level, id);
  assert.ok(source.includes(TOPICS.find((t) => t.id === "knuckle-cracking-arthritis")!.short));
});

test("the Feed swipes through every claim once, and never answers today's myth before asking it", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id }));
  const names = (list: { kind: string; topic?: { id: string } }[]) => list.map((s) => s.topic?.id ?? s.kind);
  assert.deepEqual(names(feedSlides([a, b, c, d], a)), ["b", "c", "myth", "d", "a", "end"]);
  assert.deepEqual(names(feedSlides([a, b, c, d], a, true)), ["b", "c", "d", "a", "end"]);
  assert.deepEqual(names(feedSlides([a, b])), ["a", "b", "end"]);
  assert.deepEqual(names(feedSlides([a], a)), ["myth", "a", "end"]);
});
