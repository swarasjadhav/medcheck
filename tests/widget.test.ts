import assert from "node:assert/strict";
import { test } from "node:test";
import { pickClaimOfDay, widgetView } from "../api/_lib/daily.js";
// @ts-ignore plain JS module
import { parseAppLink } from "../src/lib/deep-link.js";

const claims = [{ id: "b" }, { id: "a" }, { id: "c" }];

test("the claim of the day is the same all day and changes the next day", () => {
  const morning = pickClaimOfDay(claims, new Date("2026-12-12T01:00:00Z"));
  const evening = pickClaimOfDay(claims, new Date("2026-12-12T23:00:00Z"));
  const tomorrow = pickClaimOfDay(claims, new Date("2026-12-13T01:00:00Z"));
  assert.equal(morning, evening);
  assert.notEqual(morning, tomorrow);
  assert.equal(pickClaimOfDay([], new Date()), null);
});

test("the widget gets the rating's words, links into the app, and an AI label when it applies", () => {
  const v = widgetView({ id: "vitamin-c-colds", claim: "Vitamin C prevents colds", verdict: "limited", short: "Small effect — for some.", checked_by: "ai_checker" }, "https://medcheck.example/", new Date("2026-12-12T00:00:00Z"));
  assert.equal(v.label, "Limited evidence");
  assert.equal(v.short, "Small effect, for some.");
  assert.equal(v.ai, "Summarized by AI");
  assert.equal(v.url, "https://medcheck.example/claim/vitamin-c-colds");
  assert.equal(v.app_url, "medcheck://claim/vitamin-c-colds");
});

test("widget links open the right screen", () => {
  assert.deepEqual(parseAppLink("medcheck://check?q=coffee%20growth"), { screen: "check", claimId: null, query: "coffee growth" });
  assert.deepEqual(parseAppLink("medcheck://check"), { screen: "check", claimId: null, query: "" });
  assert.deepEqual(parseAppLink("medcheck://claim/Vitamin-C-Colds"), { screen: "claim", claimId: "vitamin-c-colds", query: "" });
  assert.deepEqual(parseAppLink("https://medcheck.example/check?q=sugar"), { screen: "check", claimId: null, query: "sugar" });
  assert.equal(parseAppLink("medcheck://claim/a/b"), null);
  assert.equal(parseAppLink("medcheck://claim/%3Cscript%3E"), null);
  assert.equal(parseAppLink("javascript:alert(1)"), null);
  assert.equal(parseAppLink("not a link"), null);
});
