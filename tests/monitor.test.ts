// The nightly monitor for published claims. No network calls, no AI calls, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, CHECK_DAYS, daysBetween, newStudyAlerts, noticeAlerts, popularIds, runMonitor, type Alert, type MonitorDeps, type WatchedClaim } from "../api/_lib/monitor.js";
import type { PubMedRecord } from "../api/_lib/pubmed.js";
import type { Evidence, Paper } from "../api/_lib/research.js";

const NOW = new Date("2026-12-27T03:30:00Z");
const claim = (id: string, over: Partial<WatchedClaim> = {}): WatchedClaim =>
  ({ id, claim: `Claim ${id} is true`, verdict: "strong", pmids: ["1"], saves: 0, watch: { covered_until: "2026-12-20", next_check_on: "2026-12-27" }, ...over });
const rec = (pmid: string, over: Partial<PubMedRecord> = {}): PubMedRecord => ({ pmid, title: `Study ${pmid}`, journal: "J", year: 2020, publicationTypes: [], abstract: "a", ...over });
const paper = (pmid: string, over: Partial<Paper> = {}): Paper =>
  ({ key: `pmid:${pmid}`, pmid, title: `New ${pmid}`, journal: "J", year: 2026, url: "u", kind: "Randomized trial", foundIn: ["PubMed"], relevance: 90, role: "direct", text: "abstract", read: true, ...over });
const found = (papers: Paper[], complete = true) => ({ papers, complete } as Evidence);

function setup(over: Partial<MonitorDeps> = {}) {
  const alerts: Alert[] = [], watch: Record<string, Parameters<MonitorDeps["setWatch"]>[1]> = {}, since: string[] = [];
  const deps: MonitorDeps = {
    claims: async () => [claim("a")],
    addAlerts: async (list) => { const fresh = list.filter((x) => !alerts.some((y) => y.claim_id === x.claim_id && y.kind === x.kind && y.pmid === x.pmid)); alerts.push(...fresh); return fresh; },
    setWatch: async (id, w) => { watch[id] = w; },
    toRedraft: async () => [], redraft: null, redraftLimit: 0, budgetLeftUsd: async () => 1,
    efetch: async (ids) => ids.map((id) => rec(id)), checkDoi: null,
    search: async (_c, s) => { since.push(s); return found([]); }, timeLeftMs: () => 280_000, now: () => NOW, ...over,
  };
  return { deps, alerts, watch, since };
}

test("how often: popular daily, disputed every 3 days, general weekly, settled monthly", () => {
  const none = new Set<string>();
  assert.equal(daysBetween({ id: "a", verdict: "unclear" }, none), 3);
  assert.equal(daysBetween({ id: "a", verdict: "limited" }, none), 7);
  assert.equal(daysBetween({ id: "a", verdict: "contradicts" }, none), CHECK_DAYS.settled);
  assert.equal(daysBetween({ id: "a", verdict: "strong" }, popularIds([{ id: "a", saves: 3 }, { id: "b", saves: 0 }])), 1);
});

test("a retraction is urgent; a correction is only flagged", () => {
  const out = noticeAlerts([claim("a", { pmids: ["1", "2", "3"] })], [rec("1", { notice: { kind: "retracted" } }), rec("2", { notice: { kind: "corrected" } }), rec("3")]);
  assert.deepEqual(out.map((a) => [a.pmid, a.kind, a.material]), [["1", "retracted", true], ["2", "corrected", false]]);
  assert.match(out[1].detail!, /often changes nothing/);
});

test("new papers: only direct ones not already cited; a new trial or review could change a rating", () => {
  const out = newStudyAlerts(claim("a"), found([paper("1"), paper("2"), paper("3", { role: "context" }), paper("4", { kind: "Observational study" }), paper("5", { kind: "Editorial or letter" }), paper("6", { relevance: 40 })]));
  assert.deepEqual(out.map((a) => [a.pmid, a.material]), [["2", true], ["4", false]]);
});

test("each check looks back to the last finished one, with an overlap, and the same news is reported once", async () => {
  const s = setup({ search: undefined });
  s.deps.search = async (_c, since) => { s.since.push(since); return found([paper("50")]); };
  const first = await runMonitor(s.deps), again = await runMonitor(s.deps);
  assert.deepEqual(s.since, ["2026-12-18", "2026-12-18"]);
  assert.deepEqual([first.new_alerts, again.new_alerts], [1, 0]);
  assert.deepEqual(s.watch.a, { last_checked_at: NOW.toISOString(), covered_until: "2026-12-27", next_check_on: addDays(NOW, 30), last_complete: true });
});

test("a search that didn't finish is tried again tomorrow and never moves the date on", async () => {
  const s = setup({ search: async () => found([], false) });
  const out = await runMonitor(s.deps);
  assert.deepEqual([out.checked, out.failed], [0, ["a"]]);
  assert.equal(s.watch.a.covered_until, undefined);
  assert.equal(s.watch.a.next_check_on, "2026-12-28");
});

test("claims that aren't due wait, though their studies are still checked for retractions", async () => {
  const s = setup({ claims: async () => [claim("a", { watch: { covered_until: "2026-12-20", next_check_on: "2027-01-05" } })], efetch: async () => [rec("1", { notice: { kind: "retracted" } })] });
  const out = await runMonitor(s.deps);
  assert.deepEqual([out.due, out.new_alerts, s.since.length], [0, 1, 0]);
});

test("Crossref can add a retraction PubMed doesn't have yet, and its failure stops nothing", async () => {
  const withDoi = async () => [rec("1", { doi: "10.1000/x" })];
  const s = setup({ efetch: withDoi, checkDoi: async () => ({ exists: true, notice: { kind: "retracted" as const } }) });
  await runMonitor(s.deps);
  assert.equal(s.alerts[0].kind, "retracted");
  const down = await runMonitor(setup({ efetch: withDoi, checkDoi: async () => { throw new Error("503"); } }).deps);
  assert.deepEqual([down.retraction_check, down.checked], ["ok", 1]);
  const pm = await runMonitor(setup({ efetch: async () => { throw new Error("down"); } }).deps);
  assert.equal(pm.retraction_check, "failed");
});

test("new drafts keep to their limit, the budget and the time left", async () => {
  const asked: string[] = [];
  const base = { toRedraft: async () => ["a", "b", "c"].map((x) => ({ claim_id: x, claim: x })), redraft: async (c: { claim_id: string }) => { asked.push(c.claim_id); return { cost_usd: 0.01, saved: { draftId: "d", claimId: c.claim_id, checkPassed: true } }; }, redraftLimit: 2 };
  assert.equal((await runMonitor(setup(base).deps)).redrafted, 2);
  assert.deepEqual(asked, ["a", "b"]);
  assert.equal((await runMonitor(setup({ ...base, budgetLeftUsd: async () => 0.01 }).deps)).redrafted, 0);
  assert.equal((await runMonitor(setup({ ...base, timeLeftMs: () => 100_000 }).deps)).redrafted, 0);
});

test("before the migration it does nothing and says why", async () => {
  const out = await runMonitor(setup({ claims: async () => null }).deps);
  assert.equal(out.ran, false);
  assert.match(out.reason!, /0013/);
});
