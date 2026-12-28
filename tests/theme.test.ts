import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { EVIDENCE_LEVELS, LEVEL_THEMES } from "../src/evidence-levels.js";

const css = readFileSync("src/index.css", "utf8");
const vars = (selector: string) => {
  const block = css.split(`${selector} {`)[1].split("\n}")[0];
  return Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6}|rgba\([^)]*\))/g)].map((m) => [m[1], m[2]]));
};
const light = vars(":root");
const dark = vars(':root[data-theme="dark"]');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("dark mode sets every color that light mode does", () => {
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
});

test("text is readable in light and dark mode (at least 4.5:1)", () => {
  for (const [name, t] of Object.entries({ light, dark })) {
    const pairs: [string, string][] = [
      ...["c-text", "c-body", "c-muted", "c-primary", "c-rust"].flatMap((c): [string, string][] => [[c, "c-bg"], [c, "c-card"]]),
      ["c-text", "c-chip"], ["c-primary", "c-good-bg"], ["c-primary", "c-selected"], ["c-muted", "c-chip"], ["c-muted", "c-tip-bg"], ["c-card", "c-primary"], ["c-body", "c-tip-bg"], ["c-text", "c-rewrite-bg"],
      ["c-body", "c-warn-bg"], ["c-warn-text", "c-warn-bg"], ["c-info-text", "c-info-bg"],
      ...Object.keys(EVIDENCE_LEVELS).flatMap((k): [string, string][] => [[`lv-${k}-text`, "c-card"], [`lv-${k}-text`, "c-bg"], [`lv-${k}-text`, `lv-${k}-tint`], ["c-text", `lv-${k}-tint`]]),
    ];
    for (const [fg, bg] of pairs) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${name}: ${fg} on ${bg} is ${contrast(t[fg], t[bg]).toFixed(2)}`);
    assert.ok(contrast(t["c-signal"], t["c-bg"]) >= 3, `${name}: graphics need 3:1`);
    for (const bg of ["c-bubble", "c-deep", "c-deep-end"]) assert.ok(contrast("#f2faf6", t[bg]) >= 4.5, `${name}: light text on ${bg}`);
    for (const fg of ["c-mint", "c-deep-muted"]) assert.ok(contrast(t[fg], t["c-deep-end"]) >= 4.5, `${name}: ${fg} on the emerald panel`);
  }
});

test("light mode's rating colors match evidence-levels.js", () => {
  for (const [k, info] of Object.entries(EVIDENCE_LEVELS)) {
    assert.equal(light[`lv-${k}`], info.color.toLowerCase());
    assert.equal(light[`lv-${k}-text`], info.text.toLowerCase());
    assert.equal(light[`lv-${k}-tint`], LEVEL_THEMES[k as keyof typeof LEVEL_THEMES].tint.toLowerCase());
  }
});

test("no screen adds an opacity to a color variable, which would break the color", () => {
  const files = readdirSync("src", { recursive: true }).map(String).filter((f) => f.endsWith(".jsx"));
  for (const f of files) assert.doesNotMatch(readFileSync(`src/${f}`, "utf8"), /\$\{(COLORS|LEVEL_COLORS|colors)[\w.[\]]*\}[0-9A-Fa-f]{2}\b/, f);
});
