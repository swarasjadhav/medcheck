import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { _setTestHooks, buildTerm, cleanPhrases, efetch, esearch, parsePubMedXml, studyTypeFromPubMed } from "../api/_lib/pubmed.js";

const xml = readFileSync(new URL("./fixtures/pubmed-sample.xml", import.meta.url), "utf8");

test("search phrases: only plain words get into the PubMed query", () => {
  assert.deepEqual(cleanPhrases(["walking", 'x" OR 1=1', "blood sugar[tiab]", "", "Blood-Sugar"]), ["walking", "blood-sugar"]);
  const term = buildTerm(["walking"], ["blood sugar"], "rct[pt]");
  assert.match(term, /^\("walking"\[tiab\]\) AND \(\("blood"\[tiab\] AND "sugar"\[tiab\]\)\) AND rct\[pt\] AND hasabstract/);
  // Short and common words are left out of a phrase, and the rest can come in any order.
  assert.match(buildTerm(["intake of sugar"], ["hyperactivity in kids"], "x"), /\("intake"\[tiab\] AND "sugar"\[tiab\]\)\) AND \(\("hyperactivity"\[tiab\] AND "kids"\[tiab\]\)\)/);
  assert.throws(() => buildTerm(["(((("], ["ok"], "x"));
  // The wider search also matches PubMed's subject headings ([tw]).
  assert.match(buildTerm(["sugar"], ["hyperactivity"], "x", "tw"), /^\("sugar"\[tw\]\) AND \("hyperactivity"\[tw\]\)/);
});

test("parses PubMed XML (synthetic fixture)", () => {
  const r = parsePubMedXml(xml);
  assert.equal(r.length, 2); // the record with a bad PMID is dropped
  assert.equal(r[0].pmid, "11111111");
  assert.equal(r[0].title, "Walking after meals and blood sugar: a test review.");
  assert.equal(r[0].abstract, "BACKGROUND: Background words. RESULTS: Result words.");
  assert.equal(r[0].year, 2024);
  assert.equal(r[1].year, 2019);
  assert.equal(studyTypeFromPubMed(r[0].publicationTypes), "Meta-analysis");
  assert.equal(studyTypeFromPubMed(r[1].publicationTypes), "Randomized trial");
});

test("esearch and efetch send tool, email and key, and retry when NCBI says slow down", async () => {
  process.env.NCBI_EMAIL = "team@example.org";
  process.env.NCBI_API_KEY = "test-key";
  const urls: string[] = [];
  let calls = 0;
  _setTestHooks({
    sleep: async () => {},
    fetch: async (url) => {
      urls.push(String(url));
      calls++;
      if (calls === 1) return new Response("", { status: 429 });
      if (String(url).includes("esearch")) return Response.json({ esearchresult: { count: "2", idlist: ["11111111", "bad", "22222222"] } });
      return new Response(xml);
    },
  });
  const s = await esearch("x");
  assert.deepEqual(s.pmids, ["11111111", "22222222"]);
  const recs = await efetch(s.pmids);
  assert.equal(recs.length, 2);
  const u = new URL(urls[1]);
  assert.equal(u.searchParams.get("tool"), "medcheck");
  assert.equal(u.searchParams.get("email"), "team@example.org");
  assert.equal(u.searchParams.get("api_key"), "test-key");
  assert.equal(calls, 3);
});

test("an error inside a 200 answer is retried, not read as zero studies", async () => {
  let calls = 0;
  _setTestHooks({
    sleep: async () => {},
    fetch: async () => {
      calls++;
      if (calls === 1) return Response.json({ error: "API rate limit exceeded" });
      if (calls === 2) return Response.json({ esearchresult: { ERROR: "Search Backend failed", idlist: [] } });
      return Response.json({ esearchresult: { count: "1", idlist: ["11111111"] } });
    },
  });
  assert.deepEqual((await esearch("x")).pmids, ["11111111"]);
  assert.equal(calls, 3);
  _setTestHooks({ sleep: async () => {}, fetch: async () => Response.json({ esearchresult: { ERROR: "Search Backend failed" } }) });
  await assert.rejects(esearch("x"), /PubMed search had an error: Search Backend failed/);
});
