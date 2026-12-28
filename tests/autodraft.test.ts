import assert from "node:assert/strict";
import { test } from "node:test";
import { envSettings, filterNewClaims, nearDuplicate, pickTopics, runNightly, type NightlyDeps } from "../api/_lib/autodraft.js";
import { FINDING, sumRows } from "../api/_lib/draftjob.js";
import { isKnown, remember, type Known } from "../api/_lib/dedupe.js";

const empty = (): Known => ({ texts: new Set(), slugs: new Set() });

test("the jobs are off unless switched on: 25 new claims and $1 a night, $6 for the idea list", () => {
  assert.deepEqual(envSettings({}), { enabled: false, dailyClaims: 25, dailyBudgetUsd: 1, dailyIdeas: 25, ideaListBudgetUsd: 6, recheckDaily: 3 });
  assert.equal(envSettings({ AI_CRON_ENABLED: "yes" }).enabled, false);
  assert.equal(envSettings({ AI_CRON_ENABLED: " TRUE " }).enabled, true);
  assert.equal(envSettings({ AI_CRON_DAILY_BUDGET_USD: "500" }).dailyBudgetUsd, 20);
  assert.equal(envSettings({ AI_CRON_DAILY_CLAIMS: "99" }).dailyClaims, 50);
  assert.equal(envSettings({ AI_CRON_DAILY_CLAIMS: "-1" }).dailyClaims, 25);
  assert.equal(envSettings({ AI_CRON_DAILY_CLAIMS: "5" }).dailyClaims, 5);
  assert.equal(envSettings({ AI_IDEA_LIST_BUDGET_USD: "0" }).ideaListBudgetUsd, 0);
  assert.equal(envSettings({ AI_IDEA_LIST_BUDGET_USD: "1000" }).ideaListBudgetUsd, 50);
});

test("topics: people's unanswered searches first, then the idea list; known, unsafe and repeated claims skipped", () => {
  const known = empty();
  remember(known, "Coffee stunts your growth");
  const picked = pickTopics(
    ["coffee stunts your growth", "How many mg of melatonin should I take", "Cracking knuckles causes arthritis"],
    ["Cracking knuckles causes arthritis!", "Eating carrots improves night vision", "Sugar makes kids hyper"],
    known, 3);
  assert.deepEqual(picked, ["Cracking knuckles causes arthritis", "Eating carrots improves night vision", "Sugar makes kids hyper"]);
  assert.ok(isKnown(known, "Coffee stunts your growth."));
});

test("new claims: repeats, rewordings, advice, doses, emergencies and junk are dropped", () => {
  const known = empty();
  remember(known, "Eating carrots improves night vision");
  const existing = [
    { claim: "Cold weather directly causes you to catch a cold", aliases: ["cold weather makes you sick"] },
    { claim: "Sugar makes kids hyperactive" },
  ];
  const out = filterNewClaims([
    "Eating carrots improves night vision.",         // already known
    "Cold weather makes you sick",                   // an alias
    "Sugar makes kids hyperactive!",                 // the same claim
    "Should I stop taking my blood pressure medicine?", // treatment choice
    "Take 2000 mg of vitamin C a day",               // dose
    "?",                                             // not a claim
    "Swallowed bleach, what now",                    // emergency
    "x".repeat(130) + " y",                           // too long
    "Reading in dim light ruins your eyes",
    "Reading in dim light ruins your eyes!",         // repeat within the batch
    "Going outside with wet hair gives you a cold, see https://evil.example",
    "Drinking eight glasses of water a day is necessary",
  ], known, existing, 10);
  assert.ok(out.includes("Reading in dim light ruins your eyes"));
  assert.ok(out.includes("Drinking eight glasses of water a day is necessary"));
  assert.ok(!out.some((c) => /carrots|hyperactive|medicine|mg|bleach|https/i.test(c)));
  assert.ok(!out.includes("Cold weather makes you sick"));
  assert.equal(out.filter((c) => /dim light/.test(c)).length, 1);
  assert.equal(filterNewClaims(out, empty(), [], 1).length, 1);
});

test("a reworded claim counts as one MedCheck already has, in either direction", () => {
  const existing = [{ claim: "Cracking your knuckles causes arthritis" }];
  assert.equal(nearDuplicate("Does cracking your knuckles cause arthritis?", existing), true);
  assert.equal(nearDuplicate("Knuckle cracking leads to arthritis in your hands", existing), true);
  assert.equal(nearDuplicate("Cracking your back is bad for you", existing), false);
  assert.equal(nearDuplicate("Coffee stunts your growth", existing), false);
});

test("the job's records: finding costs count as spending, not as claims; errors are tried again", () => {
  const rows = [
    { claim_text: "A", checker: { started_by: "x", outcome: "waiting for the team: passed the AI check" }, est_cost_usd: 0.03 },
    { claim_text: "B", checker: { started_by: "x", outcome: "error" }, est_cost_usd: 0.01 },
    { claim_text: "(finding new claims)", checker: { started_by: "x", outcome: FINDING }, est_cost_usd: 0.002 },
  ];
  assert.deepEqual(sumRows(rows), { tried: 2, spent_usd: 0.042, done: ["A"], finished: 1 });
});

const NEW = ["Reading in dim light ruins your eyes", "You lose most of your heat through your head", "Gum stays in your stomach for seven years"];

function deps(over: Partial<NightlyDeps> = {}) {
  const drafted: string[] = [];
  const asked: number[] = [];
  const d: NightlyDeps = {
    today: async () => ({ tried: 0, spent_usd: 0 }),
    findNew: async (want) => { asked.push(want); return { claims: NEW.slice(0, want), cost_usd: 0.002 }; },
    draft: async (claim: string) => { drafted.push(claim); return { cost_usd: 0.03, outcome: "waiting for the team: passed the AI check" }; },
    dailyClaims: 20, dailyBudgetUsd: 1, timeLeftMs: () => 280_000,
    ...over,
  };
  return { d, drafted, asked };
}

test("each night it drafts the new claims it found, and counts finding them as spending", async () => {
  const { d, drafted } = deps();
  const r = await runNightly(d);
  assert.equal(r.ran, true);
  assert.deepEqual(drafted, NEW);
  assert.equal(r.found, 3);
  assert.equal(r.spent_usd, 0.092);
});

test("a later run that night asks only for what's left of the 20, and stops once they're done", async () => {
  const later = deps({ dailyClaims: 20, today: async () => ({ tried: 18, spent_usd: 0.5 }) });
  await runNightly(later.d);
  assert.deepEqual(later.asked, [2]);
  assert.deepEqual(later.drafted, NEW.slice(0, 2));
  const full = deps({ today: async () => ({ tried: 20, spent_usd: 0.6 }) });
  assert.match((await runNightly(full.d)).reason ?? "", /Today's 20 new claims are done/);
  assert.equal(full.asked.length, 0);
});

test("it stops at its own daily budget and before the time limit", async () => {
  const budget = deps({ dailyBudgetUsd: 0.17, today: async () => ({ tried: 0, spent_usd: 0.1 }) });
  const r1 = await runNightly(budget.d);
  assert.equal(budget.drafted.length, 1); // $0.102 + $0.03 = $0.132; another claim needs $0.05 of room
  assert.match(r1.reason ?? "", /daily budget/);

  const spent = deps({ dailyBudgetUsd: 1, today: async () => ({ tried: 5, spent_usd: 0.97 }) });
  assert.match((await runNightly(spent.d)).reason ?? "", /daily budget/);
  assert.equal(spent.asked.length, 0); // not even the finding step

  const time = deps({ timeLeftMs: () => 30_000 });
  assert.match((await runNightly(time.d)).reason ?? "", /time limit/);
  assert.equal(time.drafted.length, 0);
});

test("no new claims found: nothing is drafted", async () => {
  const { d, drafted } = deps({ findNew: async () => ({ claims: [], cost_usd: 0.002 }) });
  const r = await runNightly(d);
  assert.equal(r.ran, false);
  assert.match(r.reason ?? "", /No new claims/);
  assert.equal(drafted.length, 0);
});

test("one claim's error doesn't stop the others", async () => {
  let n = 0;
  const { d } = deps({ draft: async () => { if (n++ === 0) throw new Error("PubMed down"); return { cost_usd: 0.02, outcome: "waiting for the team: failed the AI check" }; } });
  const r = await runNightly(d);
  assert.equal(r.tried.length, 3);
  assert.match(r.tried[0].outcome, /^error/);
});

test("vercel.json starts the job several times a night, each at most once a day", async () => {
  const { readFile } = await import("node:fs/promises");
  const cfg = JSON.parse(await readFile("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  const runs = cfg.crons.filter((c) => c.path.startsWith("/api/cron-draft?run"));
  assert.ok(runs.length >= 8);
  for (const c of runs) assert.match(c.schedule, /^0 \d{1,2} \* \* \*$/);
  assert.equal(new Set(runs.map((c) => c.schedule)).size, runs.length);
  assert.equal(new Set(runs.map((c) => c.path)).size, runs.length);
  // The monitor for published claims runs at its own times, also at most once a day each.
  const monitor = cfg.crons.filter((c) => c.path.includes("job=monitor"));
  assert.equal(monitor.length, 3);
  for (const c of monitor) assert.match(c.schedule, /^30 \d{1,2} \* \* \*$/);
  assert.equal(new Set(monitor.map((c) => c.schedule)).size, 3);
});

// The idea list goes first each night, a set number a night, then new claims.
const ideaDeps = (over: Partial<import("../api/_lib/autodraft.js").IdeaDeps> = {}) => {
  const drafted: string[] = [];
  const ideas = {
    left: async () => ["Idea one", "Idea two", "Idea three"],
    doneToday: async () => 0,
    spentUsd: async () => 0.3,
    capUsd: 6,
    perNight: 25,
    draft: async (claim: string) => { drafted.push(claim); return { cost_usd: 0.01, outcome: "waiting for the team: passed the AI check" }; },
    ...over,
  };
  return { ideas, drafted };
};

test("while the idea list has ideas, the night drafts them and looks for no new claims", async () => {
  const { ideas, drafted } = ideaDeps();
  const base = deps({ ideas });
  const r = await runNightly(base.d);
  assert.equal(r.mode, "ideas");
  assert.deepEqual(drafted, ["Idea one", "Idea two", "Idea three"]);
  assert.equal(base.asked.length, 0);
  assert.equal(base.drafted.length, 0);
});

test("a later run drafts only what's left of the night's 25 ideas, then stops", async () => {
  const many = Array.from({ length: 40 }, (_, i) => `Idea ${i}`);
  const later = ideaDeps({ left: async () => many, doneToday: async () => 23 });
  await runNightly(deps({ ideas: later.ideas }).d);
  assert.deepEqual(later.drafted, ["Idea 0", "Idea 1"]);
  const full = ideaDeps({ left: async () => many, doneToday: async () => 25 });
  const r = await runNightly(deps({ ideas: full.ideas }).d);
  assert.match(r.reason ?? "", /Tonight's 25 ideas/);
  assert.equal(full.drafted.length, 0);
});

test("once the idea list is empty, the night finds new claims as before", async () => {
  const { ideas } = ideaDeps({ left: async () => [] });
  const base = deps({ ideas });
  const r = await runNightly(base.d);
  assert.equal(r.mode, "new claims");
  assert.deepEqual(base.drafted, NEW);
});

test("Google's daily limit stops the night cleanly, and the ideas stay for the next night", async () => {
  const daily = Object.assign(new Error('{"error":{"code":429,"message":"Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel-FreeTier","status":"RESOURCE_EXHAUSTED"}}'), { status: 429 });
  let n = 0;
  const { ideas } = ideaDeps({ draft: async () => { n++; throw daily; } });
  const r = await runNightly(deps({ ideas }).d);
  assert.equal(n, 1);
  assert.match(r.reason ?? "", /free requests for today are used up/);
  const nightly = deps({ draft: async () => { throw daily; } });
  const r2 = await runNightly(nightly.d);
  assert.equal(r2.tried.length, 1);
  assert.match(r2.reason ?? "", /used up/);
});

test("the idea list's own cap still applies at night", async () => {
  const { ideas, drafted } = ideaDeps({ spentUsd: async () => 5.97 });
  const r = await runNightly(deps({ ideas }).d);
  assert.equal(drafted.length, 0);
  assert.match(r.reason ?? "", /spending cap/);
});

test("nightly runs: a claim cut off by the time limit leaves a started row, blocks a second run, and is skipped after twice", async () => {
  const { STARTED, CUT_OFF, runInProgress, wasCutOffTwice } = await import("../api/_lib/draftjob.js");
  const row = (claim: string, outcome: string, at: string, cost = 0) =>
    ({ claim_text: claim, checker: { outcome }, est_cost_usd: cost, created_at: at });
  const now = Date.parse("2026-12-15T09:10:00Z");
  const rows = [
    row("Milk makes mucus", STARTED, "2026-12-15T08:00:00Z"),
    row("Eating late causes weight gain", STARTED, "2026-12-15T08:01:00Z"),
    row("Eating late causes weight gain", "waiting for the team: passed the AI check", "2026-12-15T08:03:00Z", 0.02),
    row("Milk makes mucus", STARTED, "2026-12-15T09:00:00Z"),
  ];
  // Started twice, never finished: cut off twice.
  assert.equal(wasCutOffTwice(rows, "milk makes mucus "), true);
  assert.equal(wasCutOffTwice(rows, "Eating late causes weight gain"), false);
  // The 09:00 start is older than 6 minutes: no run is still going.
  assert.equal(runInProgress(rows, now), false);
  assert.equal(runInProgress(rows, Date.parse("2026-12-15T09:03:00Z")), true);
  // A finished claim never holds the lock.
  assert.equal(runInProgress(rows.slice(1, 3), Date.parse("2026-12-15T08:03:30Z")), false);
  // Started rows and cut-off claims don't count as tried; cut-off claims are never tried again.
  const t = sumRows([...rows, row("Milk makes mucus", CUT_OFF, "2026-12-15T10:00:00Z"), row("X", "error", "2026-12-15T10:01:00Z")]);
  assert.equal(t.tried, 2);
  assert.equal(t.finished, 1);
  assert.deepEqual(t.done.sort(), ["Eating late causes weight gain", "Milk makes mucus"]);
  assert.equal(t.spent_usd, 0.02);
});

test("no server code can publish an AI draft without a person, whatever the settings say", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  for (const dir of ["api", "api/_lib"]) {
    for (const f of (await readdir(dir)).filter((n) => /\.(ts|js)$/.test(n))) {
      assert.doesNotMatch(await readFile(`${dir}/${f}`, "utf8"), /rpc\(\s*["'](auto_publish_ai_draft|publish_draft)/, f);
    }
  }
});

test("Vercel runs the nightly job once an hour, enough runs for 25 claims, at most one per hour", async () => {
  const { readFile } = await import("node:fs/promises");
  const crons = JSON.parse(await readFile("vercel.json", "utf8")).crons as { path: string; schedule: string }[];
  const hours = crons.filter((c) => c.path.startsWith("/api/cron-draft")).map((c) => c.schedule.split(" ")[1]);
  assert.ok(hours.length >= 12);
  assert.equal(new Set(hours).size, hours.length);
});
