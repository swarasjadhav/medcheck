import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSubmission, precheck, type SubmissionDeps } from "../api/_lib/submission.js";
import type { GenFn } from "../api/_lib/gemini.js";
import type { Draft } from "../api/_lib/agent.js";

const URL_OK = "https://www.cdc.gov/sugar/kids.html";
const good = {
  claim: "Sugar makes kids hyperactive",
  summary: "The CDC page says studies have not found that sugar makes children hyperactive, even in kids whose parents think it does.",
  url: URL_OK,
  rating: "contradicts",
};

test("the precheck turns away links off the trusted sites, plain http, short summaries and bad ratings", () => {
  for (const [patch, word] of [
    [{ url: "http://www.cdc.gov/sugar" }, "link"],
    [{ url: "https://blog.example.com/sugar" }, "link"],
    [{ summary: "Too short." }, "summary"],
    [{ rating: "maybe" }, "rating"],
  ] as const) {
    const r = precheck({ ...good, ...patch });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, "not_accepted");
      assert.match(r.problems.join(" ").toLowerCase(), new RegExp(word));
    }
  }
  assert.equal(precheck(good).ok, true);
});

test("claims about someone's own treatment go to the team, not the AI", () => {
  const r = precheck({ ...good, claim: "Should I stop taking my insulin if I eat less sugar" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.status === "team_only" || r.status === "not_accepted");
});

const page = `<html><body><main><h1>Sugar and kids</h1><p>${"Studies have not found that sugar makes children hyperactive, even when parents believe it does. ".repeat(5)}</p></main></body></html>`;
const genSays = (summary: object): GenFn => async () => ({
  text: JSON.stringify(summary), finishReason: "STOP", blockReason: null, web: [], usage: { input_tokens: 500, output_tokens: 50 },
});
const draft = (rating: Draft["rating"]): Draft => ({ status: "ai_draft", category: "general_health_claim", rating, tokens: { input: 0, output: 0 }, cost_usd: 0.005 });

function deps(over: Partial<SubmissionDeps> & { saved?: string[] } = {}): SubmissionDeps {
  return {
    gen: genSays({ page_is_about_claim: true, sentences: [{ text: "Studies have not found it.", said_on_page: true }] }),
    readPage: async () => page,
    draft: async () => draft("contradicts"),
    verify: async () => ({ pass: true, reasons: [], tokens: { input: 0, output: 0 }, cost_usd: 0.001 }) as never,
    save: async (_c, _d, _k, note) => { over.saved?.push(note); return "sugar-makes-kids-hyperactive"; },
    ...over,
  };
}

const sub = () => { const r = precheck(good); if (!r.ok) throw new Error("bad fixture"); return r.sub; };

test("when everything checks out, the claim goes to the team for approval and nothing is published", async () => {
  const saved: string[] = [];
  const r = await checkSubmission(sub(), deps({ saved }));
  assert.equal(r.status, "in_review");
  assert.equal(saved.length, 1);
  assert.match(saved[0], /submission; they rated it "False"/);
  // The person never sees the AI's rating before a team member approves it.
  assert.equal("evidence_rating" in r, false);
  assert.equal(r.claim_id, "sugar-makes-kids-hyperactive");
  assert.match(String(r.message), /team/i);
});

test("a summary the page doesn't back up is held, and nothing is drafted", async () => {
  let drafted = false;
  const r = await checkSubmission(sub(), deps({
    gen: genSays({ page_is_about_claim: true, sentences: [{ text: "Sugar causes ADHD.", said_on_page: false }] }),
    draft: async () => { drafted = true; return draft("contradicts"); },
  }));
  assert.equal(r.status, "held");
  assert.match(r.problems.join(" "), /Sugar causes ADHD/);
  assert.equal(drafted, false);
});

test("a rating the AI disagrees with, or a failed second check, still goes to the team, with no rating shown", async () => {
  for (const over of [
    { draft: async () => draft("limited") },
    { verify: async () => ({ pass: false, reasons: ["x"], tokens: { input: 0, output: 0 }, cost_usd: 0 }) as never },
  ]) {
    const saved: string[] = [];
    const r = await checkSubmission(sub(), deps({ saved, ...over }));
    assert.equal(r.status, "in_review");
    assert.equal(saved.length, 1);
    assert.equal("evidence_rating" in r, false);
  }
});

test("a page that can't be opened is held", async () => {
  const r = await checkSubmission(sub(), deps({ readPage: async () => null }));
  assert.equal(r.status, "held");
});

