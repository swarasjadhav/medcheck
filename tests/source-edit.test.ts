import assert from "node:assert/strict";
import { test } from "node:test";
import { draftContent } from "../src/lib/paused-claims.js";
import { addSource, MAX_SOURCES, readSourceInput, sourceFromPubMed } from "../src/lib/source-edit.js";

test("a PubMed link or number is read as a study", () => {
  for (const s of ["29388196", " PMID: 29388196 ", "https://pubmed.ncbi.nlm.nih.gov/29388196/", "pubmed.ncbi.nlm.nih.gov/29388196", "http://www.pubmed.ncbi.nlm.nih.gov/29388196?x=1"]) {
    assert.deepEqual(readSourceInput(s), { pmid: "29388196" }, s);
  }
});

test("a page on a trusted site is accepted with the site's name", () => {
  assert.deepEqual(readSourceInput("www.cdc.gov/flu/index.html#top"), { url: "https://www.cdc.gov/flu/index.html", publisher: "CDC" });
  assert.deepEqual(readSourceInput("https://pmc.ncbi.nlm.nih.gov/articles/PMC123/"), { url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC123/", publisher: "PubMed Central" });
});

test("anything else says what to do", () => {
  for (const s of ["", "flu shot", "https://example.com/flu", "https://cdc.gov.evil.com/x", "javascript:alert(1)", "https://pubmed.ncbi.nlm.nih.gov/?term=flu", "https://www.cdc.gov/"]) {
    assert.ok("error" in readSourceInput(s), s);
  }
});

const study = (n: number) => sourceFromPubMed({ pmid: String(n), title: `T${n}`, journal: "J", year: 2020, study_type: null, url: `https://pubmed.ncbi.nlm.nih.gov/${n}/` });

test("a new source goes first; repeats and an eleventh are refused", () => {
  const out = addSource([study(1)], study(2));
  assert.ok("sources" in out);
  assert.deepEqual(out.sources.map((s) => s.pmid), ["2", "1"]);
  assert.ok("error" in addSource([study(1)], study(1)));
  assert.ok("error" in addSource(Array.from({ length: MAX_SOURCES }, (_, i) => study(i + 1)), study(99)));
});

test("edited sources replace the saved ones, and are kept when nobody edits them", () => {
  const row = { claim: "c", sources: [{ ...study(1), position: 0 }] };
  assert.deepEqual(draftContent(row, { sources: [study(2)] }).sources, [study(2)]);
  assert.deepEqual(draftContent(row).sources, [study(1)]);
});
