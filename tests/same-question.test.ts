import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { questionKey } from "../api/_lib/same-question.js";

const same = (...claims: string[]) => assert.equal(new Set(claims.map(questionKey)).size, 1, claims.map(questionKey).join(" | "));
const different = (...claims: string[]) => assert.equal(new Set(claims.map(questionKey)).size, claims.length, claims.map(questionKey).join(" | "));

test("the same question in other words shares one saved answer", () => {
  same("Does coffee stain teeth?", "Does drinking coffee discolor teeth?", "Can coffee make my teeth yellow?", "Does coffee cause dental staining?", "Coffee stains your teeth", "Does coffee discolor natural dental enamel?");
  different("Does coffee stain teeth?", "Does coffee stain artificial crowns?", "Does coffee stain teeth after whitening?");
  different("Does mouthwash repair tooth enamel?", "Does mouthwash repair teeth?");
  same("Sugar causes hyperactivity in children", "does sugar cause hyperactivity in kids");
  same("Vitamin C prevents colds", "Does vitamin c prevent the common cold?");
});

test("questions that mean something else never share an answer", () => {
  different("Does coffee cause cancer?", "Coffee never causes cancer", "Coffee doesn't cause cancer", "Coffee prevents cancer", "Cancer causes coffee");
  different("Stress causes acne", "Acne causes stress");
  different("Vitamin D prevents colds", "Vitamin C prevents colds", "Vitamin C cures colds", "Vitamin C prevents colds in athletes");
  different("Salt raises blood pressure", "Salt lowers blood pressure");
  different("Running is better than walking", "Walking is better than running");
  different("8 glasses of water a day is needed", "2 glasses of water a day is needed");
  different("Coffee is safe for teens", "Coffee is safe for adults", "Coffee is not safe for teens");
});

test("no two of the 100 benchmark claims are taken for the same question", () => {
  const claims = (JSON.parse(readFileSync("benchmark/claims.json", "utf8")) as { claims: { claim: string }[] }).claims;
  assert.equal(new Set(claims.map((c) => questionKey(c.claim))).size, 100);
});
