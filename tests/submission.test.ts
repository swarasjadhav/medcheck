// "Add a claim": the form's rules, the server's checks, and the team's approval. No network, no AI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lookUpSources, precheck, submissionContent, type LookupDeps } from "../api/_lib/submission.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";
import { checkAddClaim, checkLink, pmidFrom } from "../src/lib/add-claim.js";
import { approveSubmission, editedContent, hoursFor, isSubmission, missingParts, peopleFrom, saveSubmission } from "../src/lib/submitted-claims.js";

const CDC = "https://www.cdc.gov/sugar/kids.html";
const good = { name: "Maya Lopez", school: "Reagan HOSA", claim: "Sugar makes kids hyperactive", rating: "contradicts", note: "", links: [CDC] };
const errorsOf = (raw: object) => { const r = precheck(raw); return r.ok ? {} : r.errors; };

test("only trusted sites count as credible, and the person is told what to do instead", () => {
  assert.deepEqual(checkLink("cdc.gov/sugar/kids.html"), { ok: true, url: "https://cdc.gov/sugar/kids.html", name: "CDC" });
  assert.equal((checkLink("http://www.nhs.uk/conditions/colds") as { url: string }).url, "https://www.nhs.uk/conditions/colds");
  assert.equal((checkLink("https://pubmed.ncbi.nlm.nih.gov/123/") as { name: string }).name, "PubMed");
  assert.equal((checkLink("https://pmc.ncbi.nlm.nih.gov/articles/PMC1/") as { name: string }).name, "PubMed Central");
  for (const [link, word] of [
    ["https://blog.example.com/sugar", /can't use this site/], ["https://cdc.gov.evil.com/a", /can't use this site/],
    ["javascript:alert(1)", /web link/], ["just words", /web link/], ["https://www.cdc.gov/", /home page/],
    ["https://pubmed.ncbi.nlm.nih.gov/?term=sugar", /one study/], ["https://user:pw@cdc.gov/a", /can't use this site/],
  ] as const) {
    const r = checkLink(link);
    assert.equal(r.ok, false, link);
    assert.match((r as { message: string }).message, word, link);
  }
  assert.equal(pmidFrom("https://www.ncbi.nlm.nih.gov/pubmed/456"), "456");
  assert.equal(pmidFrom("https://pmc.ncbi.nlm.nih.gov/articles/PMC1/"), null);
});

test("a claim, a rating and one credible link are enough", () => {
  const r = precheck(good);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.sub, { name: "Maya Lopez", school: "Reagan HOSA", claim: good.claim, rating: "contradicts", note: "", sources: [{ url: CDC, name: "CDC" }] });
  assert.deepEqual(Object.keys(checkAddClaim({}).errors).sort(), ["claim", "links", "name", "rating"]);
  assert.ok(errorsOf({ ...good, links: ["", "https://blog.example.com/x"] }).links);
  assert.ok(errorsOf({ ...good, links: [CDC, CDC + "?1", CDC + "?2", CDC + "?3"] }).links);
  assert.ok(errorsOf({ ...good, rating: "maybe" }).rating);
  assert.ok(errorsOf({ ...good, links: "x" }).links);
});

test("personal details, someone's own health, doses and emergencies are stopped before anything is saved", () => {
  assert.match(errorsOf({ ...good, note: "Email me at kid@example.com" }).note!, /personal/);
  assert.match(errorsOf({ ...good, note: "I'm 14 and my school says so" }).note!, /personal/);
  assert.match(errorsOf({ ...good, claim: "Should I stop taking my insulin if I eat less sugar" }).claim!, /in general/);
  assert.match(errorsOf({ ...good, claim: "Taking 500 mg of vitamin C stops colds" }).claim!, /doses/);
  assert.match(errorsOf({ ...good, claim: "I want to die because of my headaches" }).claim!, /988/);
  assert.match(errorsOf({ ...good, note: "I want to die" }).note!, /988/);
  assert.deepEqual(errorsOf({ ...good, note: "A 2016 review of 23 trials found no effect." }), {});
});

const record = (over: Partial<PubMedRecord> = {}): PubMedRecord => ({ pmid: "123", title: "Sugar and behavior in children", journal: "JAMA", year: 1995, publicationTypes: ["Meta-Analysis"], abstract: "", ...over });
const deps = (records: PubMedRecord[], page: string | null = null): LookupDeps => ({ pubmed: async () => records, readPage: async () => page });
const sub = (links: string[]) => { const r = precheck({ ...good, links }); if (!r.ok) throw new Error("bad fixture"); return r.sub; };
const STUDY = "https://pubmed.ncbi.nlm.nih.gov/123/";

test("PubMed studies get their real title, and made-up or withdrawn ones are refused", async () => {
  const r = await lookUpSources(sub([STUDY, CDC]), deps([record()], `Sugar and your child.\n${"Studies found no link. ".repeat(20)}`));
  assert.equal(r.sources[0].title, "Sugar and behavior in children");
  assert.equal(r.sources[0].pmid, "123");
  assert.equal(r.sources[1].title, "Sugar and your child");
  assert.match((await lookUpSources(sub([STUDY]), deps([]))).error!, /doesn't have a study/);
  assert.match((await lookUpSources(sub([STUDY]), deps([record({ notice: { kind: "retracted" } })]))).error!, /withdrawn/);
});

test("a site that won't open for our server isn't refused, only marked for the team", async () => {
  const [s] = (await lookUpSources(sub([CDC]), deps([], null))).sources;
  assert.equal(s.opened, false);
  assert.equal(s.title, "CDC");
});

test("the endpoint uses no AI, and only ever saves a draft that waits for the team", () => {
  const src = readFileSync("api/submit-claim.ts", "utf8");
  assert.doesNotMatch(src, /gemini|claude|autoPublish|publish_draft/);
  assert.match(src, /origin: "request", status: "in_review"/);
});

const sources = [{ title: "Sugar and behavior in children", publisher: "JAMA", year: 1995, url: STUDY, pmid: "123", study_type: "Meta-analysis", opened: true }];
const draft = { id: "d1", origin: "request", content: submissionContent(sub([STUDY]), sources) as any };
const answer = { ...draft.content, verdict: "contradicts", short: "Sugar doesn't make kids hyperactive.", explanation: "e", limitations: "l", would_change: "w" };

test("the sender's rating is never taken as the team's, and the answer must be written first", () => {
  assert.ok(isSubmission(draft));
  assert.ok(missingParts(draft.content).includes("your rating"));
  const done = editedContent(draft.content, answer);
  assert.deepEqual(missingParts(done), []);
  assert.equal(done.submission.rating, "contradicts");
  assert.ok(missingParts(editedContent(draft.content, { ...answer, verdict: "" })).includes("your rating"));
  assert.ok(missingParts(editedContent(draft.content, { ...answer, sources: [{ title: "A blog", url: "https://blog.example.com/x" }] })).length);
});

function fakeDb(publishError = "") {
  const log: string[] = [];
  const from = (table: string) => {
    const q: any = { eq: () => q, select: () => q, update: () => { log.push(`${table}:update`); return q; }, insert: () => { log.push(`${table}:insert`); return q; },
      then: (done: any) => done({ data: [{ id: "d1" }], error: null }) };
    return q;
  };
  return { log, from, rpc: async (n: string) => { log.push(n); return { error: publishError ? new Error(publishError) : null }; } };
}

test("approving saves the answer, adds the approval, then asks the database to publish", async () => {
  const db = fakeDb();
  assert.equal((await approveSubmission(db, draft, editedContent(draft.content, answer))).published, true);
  assert.deepEqual(db.log, ["claim_drafts:update", "draft_reviews:insert", "publish_draft"]);
  const empty = fakeDb();
  await assert.rejects(approveSubmission(empty, draft, draft.content), /Still needed/);
  assert.deepEqual(empty.log, []);
  const second = await approveSubmission(fakeDb("Needs approval from 2 team member(s) (has 1)"), draft, editedContent(draft.content, answer));
  assert.equal(second.published, false);
});

test("a second reviewer who changes nothing doesn't clear the first approval", async () => {
  const saved = { ...draft, content: editedContent(draft.content, answer) };
  const db = fakeDb();
  await saveSubmission(db, saved, editedContent(saved.content, saved.content));
  assert.deepEqual(db.log, []);
});

test("a name is required, a school isn't, and contact details aren't accepted as either", () => {
  for (const name of ["", " ", "A", "123", "kid@example.com", "x".repeat(90)]) assert.ok(errorsOf({ ...good, name }).name, name);
  for (const name of ["Zoë O’Brien-Smith", "José Núñez Jr.", "李小龍"]) assert.equal(errorsOf({ ...good, name }).name, undefined, name);
  assert.deepEqual(errorsOf({ ...good, school: "" }), {});
  assert.ok(errorsOf({ ...good, school: "call 210 555 0100" }).school);
});

test("each person's approved claims are counted together, by account and by date", () => {
  const d = (id: string, created_by: string | null, status: string, name: string, created_at = "2026-12-10T12:00:00") =>
    ({ id, claim_id: id, origin: "request", status, created_by, created_at, content: { claim: id, submission: { name, school: "" } } });
  const all = [d("a", "u1", "published", "Maya"), d("b", "u1", "published", "Maya Lopez", "2026-12-20T23:30:00"), d("c", "u1", "rejected", "Maya Lopez"),
    d("e", "u2", "in_review", "Maya Lopez"), d("f", null, "published", "")];
  const [one, two, ...rest] = peopleFrom(all);
  assert.equal(rest.length, 0);
  assert.deepEqual([one.id, one.name, one.sent, one.approved.length], ["u1", "Maya Lopez", 3, 2]);
  assert.deepEqual([two.approved.length, two.waiting], [0, 1]);
  assert.equal(peopleFrom(all, { from: "2026-12-20", to: "2026-12-20" })[0].approved.length, 1);
  assert.equal(hoursFor(3, 30), 1.5);
  assert.equal(hoursFor(1, 20), 0.33);
});
