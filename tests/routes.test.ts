// Web addresses, saved copies of claims, and the site's security headers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { usableClaims } from "../src/lib/usable-claims.js";
import { ALL_PATHS, parsePath } from "../src/routes.js";

const vercel = JSON.parse(await readFile("vercel.json", "utf8"));

test("every screen has an address, and an unknown address says so instead of showing the feed", () => {
  for (const p of ALL_PATHS) assert.notEqual(parsePath(p).screen, "notFound", p);
  assert.deepEqual(parsePath("/claim/Vitamin-C-Colds/"), { screen: "claim", claimId: "vitamin-c-colds" });
  for (const p of ["/bogus", "/claim/", "/check/extra", "/claim/a/b"]) assert.equal(parsePath(p).screen, "notFound", p);
});

test("vercel.json knows every screen's address, so none of them returns a 404", () => {
  const known = vercel.rewrites[0].source.match(/^\/\((.*)\)$/)[1].split("|").map((p: string) => `/${p}`);
  for (const p of [...ALL_PATHS.filter((x) => x !== "/"), "/account/reset"]) assert.ok(known.includes(p), p);
});

test("a damaged saved claim is dropped instead of crashing the app", () => {
  const good = { id: "a", claim: "c", verdict: "limited", short: "s", explanation: "e" };
  assert.deepEqual(usableClaims([good]), [{ ...good, aliases: [], sources: [] }]);
  assert.deepEqual(usableClaims([null, 5, {}, { ...good, verdict: "great" }, { ...good, verdict: "toString" }, { ...good, claim: "" }]), []);
  assert.deepEqual(usableClaims({ not: "a list" }), []);
});

test("the security headers allow the website's one inline script and no others", async () => {
  const headers = Object.fromEntries(vercel.headers.find((h: { source: string }) => h.source === "/(.*)").headers.map((h: { key: string; value: string }) => [h.key, h.value]));
  const scripts = headers["Content-Security-Policy"].match(/script-src ([^;]*)/)[1];
  assert.doesNotMatch(scripts, /unsafe/);
  for (const f of (await readdir("website")).filter((n) => n.endsWith(".html"))) {
    for (const [, code] of (await readFile(`website/${f}`, "utf8")).matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.ok(scripts.includes(createHash("sha256").update(code).digest("base64")), `${f} has an inline script the policy blocks`);
    }
  }
});
