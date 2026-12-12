import assert from "node:assert/strict";
import { test } from "node:test";
import { envSettings, pickTopics, runAutoDraft, type AutoDraftDeps } from "../api/_lib/autodraft.js";
import { isKnown, remember, type Known } from "../api/_lib/dedupe.js";

const empty = (): Known => ({ texts: new Set(), slugs: new Set() });

test("the weekly job is off unless switched on, with small default limits", () => {
  assert.deepEqual(envSettings({}), { enabled: false, weeklyBudgetUsd: 0.25, batch: 3 });
  assert.equal(envSettings({ AI_CRON_ENABLED: "yes" }).enabled, false);
  assert.equal(envSettings({ AI_CRON_ENABLED: " TRUE " }).enabled, true);
  assert.equal(envSettings({ AI_CRON_WEEKLY_BUDGET_USD: "500", AI_CRON_BATCH: "99" }).weeklyBudgetUsd, 20);
  assert.equal(envSettings({ AI_CRON_BATCH: "99" }).batch, 10);
  assert.equal(envSettings({ AI_CRON_BATCH: "-1" }).batch, 3);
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

function deps(over: Partial<AutoDraftDeps> = {}) {
  const drafted: string[] = [];
  const d: AutoDraftDeps = {
    alreadyRanThisWeek: async () => false,
    requests: async () => ["Cracking knuckles causes arthritis"],
    ideas: async () => ["Eating carrots improves night vision", "Sugar makes kids hyper", "Cold weather causes colds"],
    known: async () => empty(),
    takeQuota: async () => true,
    draft: async (claim) => { drafted.push(claim); return { cost_usd: 0.03, outcome: "published as Summarized by AI" }; },
    weeklyBudgetUsd: 0.25, batch: 3, timeLeftMs: () => 280_000,
    ...over,
  };
  return { d, drafted };
}

test("a run drafts up to the batch size and adds up what it spent", async () => {
  const { d, drafted } = deps();
  const r = await runAutoDraft(d);
  assert.equal(r.ran, true);
  assert.equal(drafted.length, 3);
  assert.equal(r.spent_usd, 0.09);
});

test("it stops at the weekly budget, the time limit, or the daily budget, and runs once a week", async () => {
  const budget = deps({ weeklyBudgetUsd: 0.1 });
  const r1 = await runAutoDraft(budget.d);
  assert.equal(budget.drafted.length, 2); // after 2 claims ($0.06 spent), $0.05 more room would pass $0.10
  assert.match(r1.reason ?? "", /weekly budget/);

  const time = deps({ timeLeftMs: () => 30_000 });
  assert.match((await runAutoDraft(time.d)).reason ?? "", /time limit/);
  assert.equal(time.drafted.length, 0);

  const quota = deps({ takeQuota: async () => false });
  assert.match((await runAutoDraft(quota.d)).reason ?? "", /daily|Today/);
  assert.equal(quota.drafted.length, 0);

  const again = deps({ alreadyRanThisWeek: async () => true });
  assert.equal((await runAutoDraft(again.d)).ran, false);
  assert.equal(again.drafted.length, 0);
});

test("one claim's error doesn't stop the others", async () => {
  let n = 0;
  const { d } = deps({ draft: async () => { if (n++ === 0) throw new Error("PubMed down"); return { cost_usd: 0.02, outcome: "held: failed the AI check" }; } });
  const r = await runAutoDraft(d);
  assert.equal(r.tried.length, 3);
  assert.match(r.tried[0].outcome, /^error/);
});
