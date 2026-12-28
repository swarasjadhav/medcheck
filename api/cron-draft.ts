// GET /api/cron-draft: the nightly AI job. While data/claim-ideas.txt still has ideas MedCheck
// hasn't drafted, each night drafts AI_CRON_DAILY_IDEAS (default 25) of them, as "idea list" claims
// against the idea list's own cap. Once the list is empty, each night it finds up to
// AI_CRON_DAILY_CLAIMS (default 25) NEW health claims people commonly hear and drafts them for the team.
// When Google's free requests for the day run out, the run stops and the next night carries on. Vercel Cron calls it
// several times each night (schedules in vercel.json), because one run can only do 2 or 3 claims
// before Vercel's 5-minute limit; each run carries on where the last stopped.
// Where new claims come from, and how repeats and unsafe topics are kept out: api/_lib/autodraft.ts.
// Off unless AI_CRON_ENABLED=true AND the database AI switch is on with a passed safety test
// recorded (the same switch as AI answers). Needs CRON_SECRET, which Vercel sends with every cron
// call, so nobody else can start it. Vercel runs cron jobs on Production only, never on previews.
// Every draft goes to the team's review queue; none is published until a team member approves it,
// unless AI_CRON_AUTO_PUBLISH=true AND the database allows auto_publish_ai_draft (both off by
// default): then a general health claim that passes the AI double-check the first time is published at once,
// labeled "Summarized by AI", and paused automatically after 2 reports (migration 0006).
// Two runs never work at the same time, and a claim cut off by the time limit twice is skipped
// (the "started" rows in api/_lib/draftjob.ts).
// Its spending has its own daily cap (AI_CRON_DAILY_BUDGET_USD, default $1) and doesn't count toward
// the app's AI_DAILY_BUDGET_USD, so it never uses up people's searches. Its records are rows in
// ai_checks with started_by "nightly new claims" (api/_lib/draftjob.ts).
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { geminiReady, makeGen } from "./_lib/gemini.js";
import { envSettings, filterNewClaims, pickTopics, pickWellStudied, runNightly, type Existing } from "./_lib/autodraft.js";
import { FINDING, NIGHTLY_RUN, IDEA_LIST_RUN, makeDraftJob, THIN, utcMidnight } from "./_lib/draftjob.js";
import { brainstormClaims, findPopularClaims, pagesForToday, parsePageList } from "./_lib/popular.js";
import { countGoodStudies } from "./_lib/concepts.js";
import { esearch } from "./_lib/pubmed.js";
import { draftFromEvidence } from "./_lib/evidence-draft.js";
import { saveAgentDraft } from "./_lib/drafts.js";
import { MONITOR_RUN, monitorStore, runMonitor } from "./_lib/monitor.js";
import { checkAndFix } from "./_lib/repair.js";
import { adminClient } from "./_lib/server.js";
import { monthLeftUsd } from "./_lib/budget.js";

export const config = { maxDuration: 300 };

const lines = async (file: string) =>
  (await readFile(path.join(process.cwd(), "data", file), "utf8").catch(() => ""))
    .split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

// GET /api/cron-draft?job=monitor: retractions, corrections and new papers for published claims
// (api/_lib/monitor.ts). No AI and no cost, except for a few new drafts a night (AI_RECHECK_DAILY),
// which use the nightly job's own switch and budget and always wait for a person.
async function monitor(res: VercelResponse) {
  if (process.env.RESEARCH_MONITOR?.trim().toLowerCase() === "off") return res.status(200).json({ ran: false, reason: "RESEARCH_MONITOR is off." });
  const admin = adminClient();
  if (!admin) return res.status(500).json({ error: "The database isn't set up yet." });
  const started = Date.now(), timeLeftMs = () => 280_000 - (Date.now() - started);
  const settings = envSettings(process.env);
  const { data: on } = await admin.rpc("ai_answers_enabled");
  const useAi = settings.enabled && on === true && geminiReady();
  const gen = useAi ? makeGen() : null;
  const job = gen ? makeDraftJob(admin, gen, MONITOR_RUN) : null;
  const totals = job ? await job.totals(utcMidnight()) : { finished: 0 };
  const out = await runMonitor({
    ...monitorStore(admin),
    timeLeftMs,
    redraftLimit: Math.max(0, settings.recheckDaily - totals.finished),
    budgetLeftUsd: async () => {
      const spent = await Promise.all([MONITOR_RUN, NIGHTLY_RUN].map((run) => makeDraftJob(admin, gen!, run).totals(utcMidnight())));
      return Math.min(await monthLeftUsd(admin), settings.dailyBudgetUsd - spent.reduce((n, t) => n + t.spent_usd, 0));
    },
    redraft: gen && job ? async (c) => {
      const d = await draftFromEvidence(c.claim, { gen, admin, fresh: true });
      if (d.status !== "ai_draft") {
        await job.log(c.claim, d.status === "incomplete_search" ? "error" : `no draft: ${d.status}`, d.cost_usd, d.problems?.join(" "));
        return { cost_usd: d.cost_usd, saved: null };
      }
      const { draft, check } = await checkAndFix(c.claim, d, { gen, timeLeftMs });
      const cost_usd = d.cost_usd + check.cost_usd;
      const saved = await saveAgentDraft(admin, c.claim, draft, check, { claimId: c.claim_id, startedBy: MONITOR_RUN, extra: { outcome: "waiting for the team: new research" }, costUsd: cost_usd });
      await admin.from("research_alerts").update({ status: "redrafted" }).eq("claim_id", c.claim_id).eq("status", "new");
      return { cost_usd, saved };
    } : null,
  });
  // Saved searches are only ever reused for 12 hours. A month is long enough to look into a problem.
  await admin.from("research_records").delete().lt("searched_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  return res.status(200).json(out);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Not allowed." });
  if (req.query?.job === "monitor") return monitor(res);
  const settings = envSettings(process.env);
  if (!settings.enabled) return res.status(200).json({ ran: false, reason: "AI_CRON_ENABLED isn't true." });
  const admin = adminClient();
  if (!admin || !geminiReady()) return res.status(500).json({ error: "The AI isn't set up yet." });
  // No safety test recorded, or the AI switch off: don't spend anything.
  const { data: on } = await admin.rpc("ai_answers_enabled");
  if (on !== true) return res.status(200).json({ ran: false, reason: "Turn on the AI switch (after the safety test passes) first." });
  const gen = makeGen();
  const job = makeDraftJob(admin, gen, NIGHTLY_RUN);
  const ideaRun = makeDraftJob(admin, gen, IDEA_LIST_RUN);
  const started = Date.now();
  // Vercel Hobby starts each cron at any minute in its hour, so two runs can meet. Let the first finish.
  if ((await job.busy()) || (await ideaRun.busy())) return res.status(200).json({ ran: false, reason: "Another run is still working. This one stops." });
  const timeLeftMs = () => 280_000 - (Date.now() - started);
  const opts = { nightly: true, autoPublish: settings.autoPublish, timeLeftMs };
  // The month's cap covers these jobs too, so tonight's caps shrink to what is left of it.
  const left = await monthLeftUsd(admin);
  const [ideasSpent, claimsToday] = await Promise.all([ideaRun.totals(), job.totals(utcMidnight())]);

  const out = await runNightly({
    ideas: {
      perNight: settings.dailyIdeas,
      capUsd: Math.min(settings.ideaListBudgetUsd, ideasSpent.spent_usd + left),
      left: async () => {
        const [all, known] = await Promise.all([lines("claim-ideas.txt"), ideaRun.known()]);
        return pickTopics([], all, known, all.length);
      },
      doneToday: async () => (await ideaRun.totals(utcMidnight())).finished,
      spentUsd: async () => (await ideaRun.totals()).spent_usd,
      draft: (claim) => ideaRun.draftOne(claim, null, opts),
    },
    dailyClaims: settings.dailyClaims,
    dailyBudgetUsd: Math.min(settings.dailyBudgetUsd, claimsToday.spent_usd + left),
    timeLeftMs,
    today: async () => {
      const t = await job.totals(utcMidnight());
      return { tried: t.tried, spent_usd: t.spent_usd };
    },
    findNew: async (want) => {
      // Everything MedCheck has or tried, so nothing is suggested twice.
      const [known, ideas, ideaRows, myRows, { data: claims }, { data: drafts }] = await Promise.all([
        job.known(), lines("claim-ideas.txt"), ideaRun.totals(), job.totals(),
        admin.from("claims").select("claim, aliases").limit(10000),
        admin.from("claim_drafts").select("content").neq("status", "rejected").limit(10000),
      ]);
      const existing: Existing[] = [
        ...(claims ?? []).map((c) => ({ claim: String(c.claim ?? ""), aliases: (c.aliases as string[] | null) ?? [] })),
        ...(drafts ?? []).map((d) => ({ claim: String((d.content as { claim?: string })?.claim ?? "") })),
        ...ideas.map((claim) => ({ claim })),
        ...ideaRows.done.map((claim) => ({ claim })),
        ...myRows.done.map((claim) => ({ claim })),
      ].filter((e) => e.claim);
      let cost = 0;
      // 1. The trusted sites' myth-and-fact pages (two a run, rotating).
      const pages = pagesForToday(parsePageList((await lines("myth-pages.txt")).join("\n")), 2);
      const fromPages = await findPopularClaims(gen, pages).catch(() => ({ claims: [] as string[], cost_usd: 0 }));
      cost += fromPages.cost_usd;
      let claims_ = filterNewClaims(fromPages.claims, known, existing, want);
      // 2. Gemini's list of common health beliefs, told what MedCheck already has.
      if (claims_.length < want) {
        const more = await brainstormClaims(gen, existing.map((e) => e.claim));
        cost += more.cost_usd;
        claims_ = filterNewClaims([...claims_, ...more.claims], known, existing, want);
      }
      if (cost) await job.log("(finding new claims)", FINDING, cost);
      // 3. The best-studied claims first. Those with too few studies are remembered and never tried.
      const { keep, thin } = await pickWellStudied(claims_, (c) => countGoodStudies(c, esearch));
      for (const c of thin) await job.log(c, THIN, 0);
      return { claims: keep, cost_usd: cost };
    },
    draft: (claim) => job.draftOne(claim, null, opts),
  });
  return res.status(200).json(out);
}
