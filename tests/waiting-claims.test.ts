import assert from "node:assert/strict";
import { test } from "node:test";
import { addWaiting, isWaiting, readWaiting, readyClaims, removeWaiting } from "../src/lib/waiting-claims.js";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as unknown as Storage;
}

test("a waited-for claim shows as ready only once it's in the published claims list", () => {
  const s = memory();
  assert.equal(addWaiting("sugar-makes-kids-hyperactive", "Sugar makes kids hyperactive", s), true);
  assert.equal(isWaiting("sugar-makes-kids-hyperactive", s), true);
  assert.deepEqual(readyClaims(readWaiting(s), [{ id: "other" }]), []);
  const ready = readyClaims(readWaiting(s), [{ id: "sugar-makes-kids-hyperactive", claim: "Sugar makes kids hyperactive" }]);
  assert.equal(ready.length, 1);
  assert.equal(ready[0].topic.claim, "Sugar makes kids hyperactive");
  removeWaiting("sugar-makes-kids-hyperactive", s);
  assert.equal(readWaiting(s).length, 0);
});

test("asking twice keeps one entry, and odd ids are refused", () => {
  const s = memory();
  addWaiting("a-claim", "A claim", s);
  addWaiting("a-claim", "A claim", s);
  assert.equal(readWaiting(s).length, 1);
  assert.equal(addWaiting("../etc", "x", s), false);
  assert.equal(addWaiting("", "x", s), false);
  assert.equal(readWaiting(s).length, 1);
});

test("a broken saved list is treated as empty", () => {
  const s = memory();
  s.setItem("medcheck.waiting.v1", "{not json");
  assert.deepEqual(readWaiting(s), []);
});
