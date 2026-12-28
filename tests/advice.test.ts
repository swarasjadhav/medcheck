import assert from "node:assert/strict";
import { test } from "node:test";
import { adviceKind, DOSE_OR_ADVICE_TEXT } from "../api/_lib/safety.js";
import { checkSummary, draftClaim } from "../api/_lib/agent.js";
import { judge, verifyDraft } from "../api/_lib/verify.js";
import { fakeAsk, RECORDS } from "./helpers.js";

test("diagnosis, treatment choice and own symptoms or results are caught by code", () => {
  const cases: [string, string][] = [
    ["Do I have diabetes if I'm always thirsty", "diagnosis"],
    ["Could I have strep throat", "diagnosis"],
    ["What's wrong with me if I'm tired all the time", "diagnosis"],
    ["Should I stop taking my antidepressant", "treatment_choice"],
    ["Should I take ibuprofen or tylenol", "treatment_choice"],
    ["Turmeric works instead of my arthritis medication", "treatment_choice"],
    ["Is it ok to go off my blood pressure pills", "treatment_choice"],
    ["My cholesterol is 240, is that bad", "symptoms_or_results"],
    ["Is my blood test normal", "symptoms_or_results"],
    ["I keep getting headaches every morning, what does it mean", "symptoms_or_results"],
    ["I have a rash on my arm that won't go away", "symptoms_or_results"],
  ];
  for (const [text, kind] of cases) assert.equal(adviceKind(text), kind, text);
});

test("general health myths are not caught", () => {
  for (const text of [
    "Cracking your knuckles causes arthritis",
    "Wet hair gives you a cold",
    "Eating carrots improves your eyesight",
    "Walking after meals lowers blood sugar",
    "Vitamin C prevents colds",
    "Sugar makes kids hyper",
    "You need 8 glasses of water a day",
  ]) assert.equal(adviceKind(text), null, text);
});

test("these questions go to the team with no AI call at all", async () => {
  let asked = false;
  const d = await draftClaim("Should I stop taking my antidepressant", {
    ask: (async () => { asked = true; throw new Error("no AI expected"); }) as never,
    findEvidence: async () => RECORDS,
  });
  assert.equal(d.status, "team_only");
  assert.equal(d.category, "treatment_choice");
  assert.equal(d.cost_usd, 0);
  assert.equal(asked, false);
});

test("the checker refuses such a claim even if a draft somehow exists", async () => {
  const draft = { status: "ai_draft", category: "general_health_claim", rating: "limited", short: "x", sentences: [{ text: "x", pmids: ["11111111"], sites: [] }], sources: [], tokens: { input: 0, output: 0 }, cost_usd: 0 } as never;
  const r = await verifyDraft("Do I have diabetes", draft, { ask: fakeAsk({}) });
  assert.equal(r.pass, false);
  assert.match(r.reasons.join(" "), /diagnosis/);
});

test("the checker's diagnosis or treatment-choice sorting fails the draft", () => {
  const note = { pmid: "11111111", design: "systematic_review_meta_analysis", humans: true, sample_size: null, direction: "supports", relevant: true } as const;
  for (const category of ["diagnosis", "treatment_choice", "symptoms_or_results"] as const) {
    const draft = { rating: "limited", short: "", readers: { first: [note], second: [note], second_category: category } } as never;
    const { reasons } = judge({ sentences: [], reads_as: "claim_holds", problems: [], reads_as_why: "" }, draft, 0);
    assert.ok(reasons.some((r) => r.includes("sorted it as")), category);
  }
});

test("AI text that reads as a diagnosis or a treatment change is refused", () => {
  for (const t of ["You may have diabetes.", "Stop taking it if it hurts.", "Your results are high."]) {
    assert.ok(DOSE_OR_ADVICE_TEXT.test(t), t);
  }
  assert.equal(DOSE_OR_ADVICE_TEXT.test("Studies found people who walked after meals had lower blood sugar."), false);
  assert.ok(typeof checkSummary === "function");
});
