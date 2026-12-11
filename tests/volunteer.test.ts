import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-ignore plain JS module
import { buildSubmission, claimSlug, hoursCsv } from "../src/lib/volunteer-form.js";

const form = {
  claim: "Cracking your knuckles causes arthritis",
  short: "No, studies don't find a link.",
  explanation: "Studies comparing people who crack their knuckles with people who don't found no difference in arthritis.",
  limitations: "Most studies were small and looked back in time.",
  wouldChange: "A large study following people for years that found a link.",
  verdict: "contradicts",
  sources: [
    { pmid: "123", checked: true, title: "A study", journal: "J", year: 2011, url: "https://pubmed.ncbi.nlm.nih.gov/123/", study_type: "cohort" },
    { url: "https://example.org/review", title: "A review", publisher: "Org", year: "2020" },
  ],
};

test("a complete submission becomes draft content", () => {
  const { errors, content } = buildSubmission(form);
  assert.deepEqual(errors, {});
  assert.ok(content);
  assert.equal(content.sources.length, 2);
  assert.equal(content.sources[1].year, 2020);
  assert.equal(content.would_change, form.wouldChange);
});

test("missing pieces are named", () => {
  const { errors, content } = buildSubmission({ ...form, verdict: "", short: "", sources: [] });
  assert.equal(content, null);
  assert.ok(errors.verdict && errors.short && errors.sources);
});

test("an unchecked PubMed ID or a non-https link is refused", () => {
  assert.ok(buildSubmission({ ...form, sources: [{ pmid: "1", checked: false }] }).errors.sources);
  assert.ok(buildSubmission({ ...form, sources: [{ url: "javascript:alert(1)", title: "x y z" }] }).errors.sources);
  assert.ok(buildSubmission({ ...form, sources: [{ url: "http://a.org", title: "x y z" }] }).errors.sources);
});

test("ids are link-safe and end in a random part", () => {
  const id = claimSlug("Does vitamin C cure colds? Yes!!", () => 0);
  assert.equal(id, "does-vitamin-c-cure-colds-yes-aaaaa");
  assert.match(claimSlug("x".repeat(300)), /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(claimSlug("a ".repeat(100)).length <= 80);
});

test("the hours file escapes commas and stops spreadsheet formulas", () => {
  const csv = hoursCsv([{ display_name: "=HYPERLINK(1)", school: "North, High", email: "a@b.c", status: "active", submitted: 3, approved: 2, hours: 1 }]);
  const line = csv.split("\n")[1];
  assert.match(line, /^'=HYPERLINK\(1\),"North, High",a@b\.c,active,3,2,1$/);
});
