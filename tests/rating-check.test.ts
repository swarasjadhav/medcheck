import assert from "node:assert/strict";
import { test } from "node:test";
import { summaryContradictsRating as check } from "../src/lib/rating-check.js";
import { isLinkClaim } from "../api/_lib/rubric.js";
import { TOPICS } from "../src/topics-data.js";

test("a hedged summary can't go out as Strong (the chocolate and acne draft)", () => {
  assert.ok(check("Research suggests that chocolate consumption is linked to the exacerbation or development of acne in some populations.", "strong", { claim: "Chocolate causes acne" }));
  assert.ok(check("Studies found a small benefit in some people.", "strong"));
  assert.equal(check("Reviews of trials consistently find that regular exercise lowers blood pressure.", "strong"), null);
  // For a claim that is itself about a link, link words fit Strong.
  assert.equal(check("Reviews consistently find smoking is linked with lung cancer.", "strong", { claim: "Smoking is linked to lung cancer" }), null);
});

test("Unclear with a summary that reads like False is flagged, but 'too few studies' is fine", () => {
  assert.ok(check("Research does not support the claim that spicy food causes stomach ulcers, and some studies suggest it may offer protection.", "unclear"));
  assert.equal(check("Research does not consistently support the claim that coffee consumption causes dehydration in healthy people.", "unclear"), null);
  assert.equal(check("No evidence they work, but also almost no studies exist either way.", "unclear"), null);
});

test("Contradicts with an 'unclear' summary is flagged; Limited with a 'not supported' summary is flagged", () => {
  assert.ok(check("It is unclear whether coffee affects growth.", "contradicts"));
  assert.equal(check("Research does not support the claim that coffee stunts growth.", "contradicts"), null);
  assert.ok(check("Studies do not support the claim that detox teas remove toxins.", "limited"));
  assert.equal(check("Breakfast habits are associated with better health, but evidence for a direct effect is limited.", "limited"), null);
});

test("none of MedCheck's 21 team-written claims is flagged", () => {
  for (const t of TOPICS) assert.equal(check(t.short, t.verdict, { claim: t.claim }), null, t.claim);
});

test("the server and the app use the same link-claim rule", () => {
  assert.equal(isLinkClaim("Stress is linked to ulcers"), true);
  assert.equal(isLinkClaim("Stress causes ulcers"), false);
});
