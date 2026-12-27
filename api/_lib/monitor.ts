// The nightly monitor (api/cron-draft.ts with ?job=monitor). It keeps published claims up to date:
//
//   1. Every night, asks PubMed (and Crossref, a few at a time) whether any study a published claim
//      cites was retracted, corrected or warned about.
//   2. For the claims that are due, looks for papers the databases ADDED since the last check. It goes by
//      the day a database added a paper, not the paper's date, since papers are often added late.
//   3. Drafts a new rating for a few claims whose news could change it. A person approves it.
//
// It never publishes and never changes a published claim. Steps 1 and 2 use no AI and cost nothing.
// A correction is only flagged: it doesn't make a study wrong.
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkDoi } from "./crossref.js";
import type { SavedDraft } from "./drafts.js";
import { efetch, isRetracted, type Notice, type PubMedRecord } from "./pubmed.js";
import { realDeps, research, type Evidence, type Paper } from "./research.js";
import type { Rating } from "./rubric.js";

/** The name of these runs in ai_checks. */
export const MONITOR_RUN = "new research check";

export type WatchedClaim = { id: string; claim: string; verdict: Rating; pmids: string[]; saves: number;
  watch: { covered_until: string | null; next_check_on: string } | null };
export type Alert = { claim_id: string; kind: "new_study" | Notice["kind"]; pmid: string; title: string; detail: string | null; material: boolean };

/** Days between searches for new papers. Settled claims change slowly; disputed ones don't. */
export const CHECK_DAYS = { popular: 1, conflicting: 3, general: 7, settled: 30 } as const;
/** This many of the most saved claims count as popular. */
export const POPULAR = 10;

/** How often one claim is checked. Pure. */
export const daysBetween = (c: Pick<WatchedClaim, "id" | "verdict">, popular: Set<string>): number =>
  popular.has(c.id) ? CHECK_DAYS.popular : c.verdict === "unclear" ? CHECK_DAYS.conflicting : c.verdict === "limited" ? CHECK_DAYS.general : CHECK_DAYS.settled;

export const popularIds = (claims: Pick<WatchedClaim, "id" | "saves">[]) =>
  new Set(claims.filter((c) => c.saves > 0).sort((a, b) => b.saves - a.saves).slice(0, POPULAR).map((c) => c.id));

const day = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => day(new Date(d.getTime() + n * 86_400_000));

const NOTICE_TEXT: Record<Notice["kind"], string> = {
  retracted: "The journal withdrew this study. The claim has to be rated again without it.",
  concern: "The journal warned that this study may have problems. A person should decide if it still counts.",
  corrected: "The journal published a correction. This often changes nothing: check whether the numbers used here changed.",
  updated: "A newer version of this paper is out. Check whether it says the same.",
};

/** Alerts for cited studies with a retraction, correction or warning on record. Pure. */
export function noticeAlerts(claims: Pick<WatchedClaim, "id" | "pmids">[], records: Pick<PubMedRecord, "pmid" | "title" | "notice" | "publicationTypes">[]): Alert[] {
  const byId = new Map(records.map((r) => [r.pmid, r]));
  return claims.flatMap((c) => c.pmids.flatMap((pmid) => {
    const r = byId.get(pmid);
    const kind = r && (isRetracted(r) ? "retracted" as const : r.notice?.kind);
    if (!r || !kind) return [];
    return [{ claim_id: c.id, kind, pmid, title: r.title.slice(0, 600), detail: [NOTICE_TEXT[kind], r.notice?.ref].filter(Boolean).join(" ").slice(0, 600), material: kind === "retracted" || kind === "concern" }];
  }));
}

const STRONG: Paper["kind"][] = ["Meta-analysis", "Systematic review", "Guideline", "Randomized trial"];
/** Alerts for new papers that name the whole claim. Off-topic and background ones stay out. Pure. */
export function newStudyAlerts(claim: Pick<WatchedClaim, "id" | "pmids">, e: Pick<Evidence, "papers">, max = 5): Alert[] {
  return e.papers.filter((p) => p.pmid && p.role === "direct" && !claim.pmids.includes(p.pmid) && p.relevance >= 70
      && !["Editorial or letter", "Case report", "Animal study", "Lab study"].includes(p.kind))
    .slice(0, max)
    .map((p) => ({ claim_id: claim.id, kind: "new_study" as const, pmid: p.pmid!, title: p.title.slice(0, 600),
      detail: [p.kind, p.journal, p.year].filter(Boolean).join(", ").slice(0, 600), material: STRONG.includes(p.kind) }));
}

export type MonitorDeps = {
  /** null: migration 0013 hasn't been run. */
  claims: () => Promise<WatchedClaim[] | null>;
  /** Saves alerts not reported before. Returns the new ones. */
  addAlerts: (alerts: Alert[]) => Promise<Alert[]>;
  setWatch: (claimId: string, w: { last_checked_at: string; covered_until?: string; next_check_on: string; last_complete: boolean }) => Promise<void>;
  /** Claims with open news that could change the rating, oldest first. */
  toRedraft: () => Promise<{ claim_id: string; claim: string }[]>;
  redraft: ((c: { claim_id: string; claim: string }) => Promise<{ cost_usd: number; saved: SavedDraft | null }>) | null;
  /** Most claims to re-rate, and money left for it, tonight. */
  redraftLimit: number;
  budgetLeftUsd: () => Promise<number>;
  efetch?: typeof efetch;
  search?: (claim: string, since: string) => Promise<Evidence>;
  checkDoi?: typeof checkDoi | null;
  timeLeftMs: () => number;
  now?: () => Date;
};
export type MonitorReport = {
  ran: boolean; reason?: string;
  claims: number; studies_checked: number; retraction_check: "ok" | "failed";
  due: number; checked: number; failed: string[]; new_alerts: number; redrafted: number; cost_usd: number;
};

const ROOM_MS = 40_000, REDRAFT_ROOM_MS = 200_000, ROOM_USD = 0.05;
/** Papers are sometimes added with a day's delay, so each check looks back a little further. */
const OVERLAP_DAYS = 2;

export async function runMonitor(deps: MonitorDeps): Promise<MonitorReport> {
  const now = deps.now?.() ?? new Date();
  const out: MonitorReport = { ran: true, claims: 0, studies_checked: 0, retraction_check: "ok", due: 0, checked: 0, failed: [], new_alerts: 0, redrafted: 0, cost_usd: 0 };
  const claims = await deps.claims();
  if (!claims) return { ...out, ran: false, reason: "Run migration 0013_research_records.sql in Supabase first." };
  out.claims = claims.length;

  // 1. Retractions, corrections and warnings on every cited study.
  const cited = [...new Set(claims.flatMap((c) => c.pmids))];
  let records: PubMedRecord[] = [];
  try {
    records = cited.length ? await (deps.efetch ?? efetch)(cited) : [];
    out.studies_checked = records.length;
    // Crossref often hears of a retraction before PubMed. A different part of the list each night.
    const withDoi = records.filter((r) => r.doi && !r.notice);
    const size = 30, start = withDoi.length ? (Math.floor(now.getTime() / 86_400_000) * size) % withDoi.length : 0;
    if (deps.checkDoi !== null) for (const r of [...withDoi.slice(start), ...withDoi.slice(0, start)].slice(0, size)) {
      if (deps.timeLeftMs() < ROOM_MS * 3) break;
      const c = await (deps.checkDoi ?? checkDoi)(r.doi!).catch(() => null);
      if (!c) break; // Crossref is busy or down: PubMed's answer stands, and tomorrow is another try.
      if (c.notice) r.notice = c.notice;
    }
    out.new_alerts += (await deps.addAlerts(noticeAlerts(claims, records))).length;
  } catch (e) {
    out.retraction_check = "failed";
    console.warn(`Monitor: the retraction check failed: ${(e as Error)?.message}`);
  }

  // 2. New papers for the claims that are due, longest wait first.
  const popular = popularIds(claims), today = day(now);
  const due = claims.filter((c) => !c.watch || c.watch.next_check_on <= today)
    .sort((a, b) => (a.watch?.next_check_on ?? "").localeCompare(b.watch?.next_check_on ?? ""));
  out.due = due.length;
  const search = deps.search ?? ((claim: string, since: string) => research(claim, realDeps(), { depth: "full", since }));
  for (const c of due) {
    if (deps.timeLeftMs() < ROOM_MS) break;
    // A claim never watched before: look back 30 days. What came earlier was in its first search.
    const since = addDays(c.watch?.covered_until ? new Date(`${c.watch.covered_until}T00:00:00Z`) : new Date(now.getTime() - 28 * 86_400_000), -OVERLAP_DAYS);
    const e = await search(c.claim, since).catch(() => null);
    if (!e?.complete) {
      // Not finished: covered_until stays where it was, so nothing added meanwhile is missed.
      out.failed.push(c.id);
      await deps.setWatch(c.id, { last_checked_at: now.toISOString(), next_check_on: addDays(now, 1), last_complete: false });
      continue;
    }
    out.new_alerts += (await deps.addAlerts(newStudyAlerts(c, e))).length;
    await deps.setWatch(c.id, { last_checked_at: now.toISOString(), covered_until: today, next_check_on: addDays(now, daysBetween(c, popular)), last_complete: true });
    out.checked++;
  }

  // 3. A few new drafts, only for news that could change a rating.
  if (deps.redraft && deps.redraftLimit > 0) {
    for (const c of (await deps.toRedraft()).slice(0, deps.redraftLimit)) {
      if (deps.timeLeftMs() < REDRAFT_ROOM_MS || (await deps.budgetLeftUsd()) < ROOM_USD) break;
      try {
        const r = await deps.redraft(c);
        out.cost_usd += r.cost_usd;
        if (r.saved) out.redrafted++;
      } catch (e) {
        console.warn(`Monitor: couldn't re-draft ${c.claim_id}: ${(e as Error)?.message}`);
      }
    }
  }
  return out;
}

const PAGE = 1000;
/** Every row of a query, a page at a time (the database returns at most 1,000 at once). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) return rows;
  }
}

/** The database side of the monitor. */
export function monitorStore(admin: SupabaseClient): Pick<MonitorDeps, "claims" | "addAlerts" | "setWatch" | "toRedraft"> {
  return {
    claims: async () => {
      const { error } = await admin.from("claim_watch").select("claim_id").limit(1);
      if (error) return null;
      const [claims, watch, saves] = await Promise.all([
        all<{ id: string; claim: string; verdict: Rating; sources: { pmid: string | null }[] }>((a, b) => admin.from("claims").select("id, claim, verdict, sources(pmid)").eq("status", "published").order("id").range(a, b)),
        all<{ claim_id: string; covered_until: string | null; next_check_on: string }>((a, b) => admin.from("claim_watch").select("claim_id, covered_until, next_check_on").order("claim_id").range(a, b)),
        all<{ claim_id: string }>((a, b) => admin.from("saved_claims").select("claim_id").order("claim_id").range(a, b)),
      ]);
      const byId = new Map(watch.map((w) => [w.claim_id, w]));
      const count = new Map<string, number>();
      for (const s of saves) count.set(s.claim_id, (count.get(s.claim_id) ?? 0) + 1);
      return claims.map((c) => ({ id: c.id, claim: c.claim, verdict: c.verdict, pmids: [...new Set(c.sources.flatMap((s) => s.pmid ?? []))], saves: count.get(c.id) ?? 0, watch: byId.get(c.id) ?? null }));
    },
    addAlerts: async (alerts) => {
      if (!alerts.length) return [];
      const { data, error } = await admin.from("research_alerts").upsert(alerts, { onConflict: "claim_id,kind,pmid", ignoreDuplicates: true }).select("claim_id, kind, pmid, title, detail, material");
      if (error) throw new Error(`Couldn't save the alerts: ${error.message}`);
      const added = (data ?? []) as Alert[];
      const notices = added.filter((a) => a.kind === "retracted" || a.kind === "concern");
      if (notices.length) {
        await admin.from("claim_history").insert(notices.map((a) => ({ claim_id: a.claim_id, kind: "notice",
          note: `${a.kind === "retracted" ? "A cited study was retracted" : "A journal warned about a cited study"} (PMID ${a.pmid}). The team is looking at it.` })));
      }
      return added;
    },
    setWatch: async (claim_id, w) => {
      const { error } = await admin.from("claim_watch").upsert({ claim_id, ...w }, { onConflict: "claim_id" });
      if (error) console.warn(`Monitor: couldn't save the watch date: ${error.message}`);
    },
    toRedraft: async () => {
      const { data } = await admin.from("research_alerts").select("claim_id, claims(claim)").eq("status", "new").eq("material", true).order("created_at").limit(50);
      const { data: waiting } = await admin.from("claim_drafts").select("claim_id").in("status", ["editing", "in_review"]);
      const busy = new Set((waiting ?? []).map((d) => d.claim_id));
      const seen = new Set<string>();
      return ((data ?? []) as unknown as { claim_id: string; claims: { claim: string } | null }[]).flatMap((a) => {
        if (!a.claims || busy.has(a.claim_id) || seen.has(a.claim_id)) return [];
        seen.add(a.claim_id);
        return [{ claim_id: a.claim_id, claim: a.claims.claim }];
      });
    },
  };
}
