import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePath, pathFor } from "../src/routes.js";
import { parseAppLink } from "../src/lib/deep-link.js";
import { withSearch } from "../src/lib/recent-searches.js";
import { isLink, tidyPaste } from "../src/lib/search-input.js";
import { evidenceChanges, loadHistory, newestClaims, newestStudies, ratingCounts } from "../src/lib/radar.js";
import { topLinks } from "../src/lib/research-view.js";
import { TOPICS } from "../src/topics-data.js";

test("Check is the home page, and addresses from before the four pages still work", () => {
  assert.equal(pathFor("check"), "/");
  for (const [path, screen] of [["/", "check"], ["/check", "check"], ["/saved", "library"], ["/library", "library"], ["/discover", "discover"], ["/radar", "radar"], ["/quiz", "quiz"], ["/ask", "ask"], ["/nope", "check"]]) {
    assert.equal(parsePath(path).screen, screen, path);
  }
  assert.equal(parseAppLink("medcheck://")?.screen ?? "check", "check");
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
