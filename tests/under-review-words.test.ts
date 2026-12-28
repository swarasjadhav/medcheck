import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Claims nobody has checked are in search results, lists and Ask. Anywhere that says "we've checked"
// has to look at who checked the claim first.
test("search, Ask and Add a claim only say a claim was checked when a person checked it", () => {
  for (const file of ["screens/FactCheckScreen", "screens/ChatScreen", "screens/AddClaimScreen", "screens/RadarScreen", "screens/FeedScreen", "SearchAnswer"]) {
    readFileSync(`src/${file}.jsx`, "utf8").split("\n").forEach((line, i) => {
      if (/((we've|we have)|(?<!no one on )our team has) (already )?checked|newly checked|checked claims? found/i.test(line)) assert.match(line, /provenance\(/, `${file}:${i + 1}`);
    });
  }
  assert.match(readFileSync("src/ui.jsx", "utf8").split("export function ClaimRow")[1].split("export function")[0], /Under review/);
});
