// The team's review screen at /review. Web only, and only for people in the team_members table.
// The database enforces every rule itself; this screen just shows the buttons.
import React, { useCallback, useEffect, useState } from "react";
import { callApi } from "../lib/api.js";
import { supabase } from "../lib/supabase.js";
import { isNativeApp, SITE_URL } from "../config.js";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import { hoursCsv } from "../lib/volunteer-form.js";
import { EVAL_CASES, MIN_PASSED, TEAM_CASES, scoreEval } from "../lib/accuracy-score.js";
import { summaryContradictsRating } from "../lib/rating-check.js";
import { sortForPublishAll } from "../lib/publish-all.js";
import { onlyOneTab, orGiveUp, PAUSE_AFTER_USD, clearProgress, loadLastRun, loadProgress, needsRetest, resultsText, retestAccuracy, runAccuracy, saveLastRun, saveProgress } from "../lib/accuracy-run.js";
import PausedClaims from "../PausedClaims.jsx";
import TeamTotals from "../TeamTotals.jsx";
import SubmittedClaims from "../SubmittedClaims.jsx";
import { ResearchFolds, VerdictCard } from "../ResearchDetails.jsx";
import { BackButton, COLORS, LEVEL_COLORS, SANS, SERIF, ScreenTitle, primaryButton, secondaryButton } from "../ui.jsx";

// Loaded only when the tab opens, so visitors never download the unpublished claims.
const NewClaims = React.lazy(() => import("../NewClaims.jsx"));

const TABS = [
  { id: "add", label: "Add claims" },
  { id: "drafts", label: "Drafts" },
  { id: "users", label: "From users" },
  { id: "new", label: "New claims" },
  { id: "paused", label: "Paused claims" },
  { id: "requests", label: "Requests" },
  { id: "reports", label: "Reports" },
  { id: "updates", label: "New research" },
  { id: "research", label: "Research" },
  { id: "volunteers", label: "Volunteers" },
  { id: "accuracy", label: "Accuracy test" },
  { id: "totals", label: "Totals" },
];

const card = { background: COLORS.white, boxShadow: "var(--shadow)", borderRadius: 16, padding: 14, marginBottom: 12, fontFamily: SANS, fontSize: 14, color: COLORS.body };
const small = { fontSize: 12.5, color: COLORS.muted };

function Message({ children, tone = "info" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} style={{ fontFamily: SANS, fontSize: 14, color: tone === "error" ? COLORS.rust : COLORS.body }}>
      {children}
    </p>
  );
}

const MIN_REASON = 20;

function DraftCard({ draft, me, onChanged }) {
  const c = draft.content || {};
  const level = EVIDENCE_LEVELS[c.verdict];
  const reviews = draft.draft_reviews || [];
  const approvals = reviews.filter((r) => r.decision === "approve").length;
  const mine = reviews.find((r) => r.reviewer_id === me);
  const check = draft.ai_checks?.[0];
  // A failed double-check, or a one-line summary that doesn't fit the rating, needs a written reason
  // before anyone approves or publishes it, so a warning can't be clicked past.
  const offRating = draft.origin === "ai" ? summaryContradictsRating(c.short, c.verdict, { claim: c.claim }) : null;
  const needsReason = Boolean((check && !check.passed) || offRating);
  const [note, setNote] = useState("");
  const reasonOk = !needsReason || note.trim().length >= MIN_REASON;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const act = async (fn, okText) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ text: okText });
      onChanged();
    } catch (e) {
      setMsg({ text: e.message || String(e), tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const review = (decision) =>
    act(async () => {
      // Your own review: add it, or change it if you already left one.
      const row = { decision, note: note || null };
      const { error } = mine
        ? await supabase.from("draft_reviews").update(row).eq("draft_id", draft.id).eq("reviewer_id", me)
        : await supabase.from("draft_reviews").insert({ draft_id: draft.id, ...row });
      if (error) throw error;
    }, decision === "approve" ? "Approved." : "Sent back with your note.");
  const publish = () =>
    act(async () => {
      if (needsReason) {
        // The reason is kept with your approval, so the team can see why it went out despite the warning.
        const row = { decision: "approve", note: note.trim() };
        const { error: e } = mine
          ? await supabase.from("draft_reviews").update(row).eq("draft_id", draft.id).eq("reviewer_id", me)
          : await supabase.from("draft_reviews").insert({ draft_id: draft.id, ...row });
        if (e) throw e;
      }
      const { error } = await supabase.rpc("publish_draft", { p_draft: draft.id });
      if (error) throw error;
    }, "Published.");
  const reject = () =>
    act(async () => {
      const { error } = await supabase.from("claim_drafts").update({ status: "rejected" }).eq("id", draft.id);
      if (error) throw error;
    }, "Rejected.");

  return (
    <article style={card}>
      <div style={small}>
        {draft.origin === "ai" ? "AI draft" : draft.origin === "volunteer" ? "Volunteer draft (you can approve it; the volunteer can't)" : "Team draft"} · {new Date(draft.created_at).toLocaleDateString()} · {approvals} approval{approvals === 1 ? "" : "s"}
      </div>
      <h3 style={{ fontFamily: SERIF, fontSize: 17, margin: "6px 0" }}>"{c.claim}"</h3>
      <div style={{ fontWeight: 700, color: LEVEL_COLORS[c.verdict]?.text || COLORS.dark }}>{level?.label || c.verdict}</div>
      <p style={{ margin: "6px 0" }}>{c.short}</p>
      {c.ai?.assessment && c.ai.assessment.rating === c.verdict && <VerdictCard assessment={c.ai.assessment} />}
      <ResearchFolds research={c.ai?.research} assessment={c.ai?.assessment} claim={c.claim} claimId={null} report={false} />
      <details>
        <summary style={{ cursor: "pointer", color: COLORS.teal, fontWeight: 600 }}>Read the whole draft and its sources</summary>
        <p>{c.explanation}</p>
        <p><strong>Limitations:</strong> {c.limitations}</p>
        <p><strong>What would change this:</strong> {c.would_change}</p>
        {c.ai?.cited?.sentences && (
          <ol style={small}>
            {[...c.ai.cited.sentences, ...(c.ai.cited.limitations || [])].map((s, i) => (
              <li key={i}>{s.text} <em>({[...(s.pmids || []).map((p) => `PMID ${p}`), ...(s.sites || []).map((w) => `website ${w}`)].join(", ")})</em></li>
            ))}
          </ol>
        )}
        {c.ai?.websites?.length > 0 && (
          <div style={small}>
            <strong>Website quotes the AI used</strong> (from the search tool, word for word):
            <ul>
              {c.ai.websites.map((w) => (
                <li key={w.id}>{w.id}, {w.site}: {w.quotes.map((q) => `"${q}"`).join(" ")}</li>
              ))}
            </ul>
          </div>
        )}
        <ul>
          {(c.sources || []).map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span style={small}>{[s.study_type, s.publisher, s.year].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
        {c.ai?.trace && (
          <p style={small}>How the rating was picked: {c.ai.trace.join("; ")}</p>
        )}
      </details>
      {check && (
        <p style={{ ...small, color: check.passed ? COLORS.teal : COLORS.rust }}>
          AI double-check: {check.passed ? (check.checker?.fixed ? "passed after the AI fixed its first draft. Please read it before you approve it." : "passed") : `didn't pass. ${(check.reasons || []).join(" ")}`}
        </p>
      )}
      {offRating && (
        <p style={{ ...small, color: COLORS.rust, fontWeight: 600 }}>Rating and summary don't match: {offRating}</p>
      )}
      {check?.checker?.started_by && (
        <p style={small}>Where it came from: {check.checker.started_by}.</p>
      )}
      {mine && <p style={small}>You {mine.decision === "approve" ? "approved this" : "asked for changes"}{mine.note ? `: "${mine.note}"` : "."}</p>}
      {needsReason && (
        <p style={{ ...small, color: COLORS.rust }}>
          Because of the warning above, write why this draft is right before you approve or publish it. Otherwise, ask for changes or reject it.
        </p>
      )}
      <label style={{ display: "block", ...small, marginTop: 8 }}>
        {needsReason ? `Your reason (at least ${MIN_REASON} characters)` : "Note (optional)"}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} style={{ display: "block", width: "100%", padding: 6, borderRadius: 8, border: `1px solid ${COLORS.border}`, boxSizing: "border-box" }} />
      </label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        <button disabled={busy || !reasonOk} onClick={() => review("approve")} style={primaryButton}>Approve</button>
        <button disabled={busy} onClick={() => review("request_changes")} style={secondaryButton}>Ask for changes</button>
        <button disabled={busy || !reasonOk} onClick={publish} style={secondaryButton}>Publish</button>
        <button disabled={busy} onClick={reject} style={{ ...secondaryButton, color: COLORS.rust }}>Reject</button>
      </div>
      {msg && <Message tone={msg.tone}>{msg.text}</Message>}
    </article>
  );
}

function useTable(load) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const { data, error: e } = await load();
    if (e) setError(e.message);
    else setRows(data || []);
  }, [load]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { rows, error, refresh };
}

const loadDrafts = () =>
  supabase
    .from("claim_drafts")
    .select("id, claim_id, content, origin, status, created_at, draft_reviews(reviewer_id, decision, note), ai_checks(passed, reasons, checker, created_at)")
    .in("status", ["editing", "in_review"])
    .neq("origin", "request") // claims people added have their own tab, From users
    .order("created_at", { ascending: true })
    .limit(50);
const loadRequests = () => supabase.from("claim_requests").select("id, claim_text, status, created_at").eq("status", "new").order("created_at").limit(100);
const loadReports = () => supabase.from("content_reports").select("id, claim_id, ai_draft_id, reason, details, status, created_at").eq("status", "new").order("created_at").limit(100);

// The short AI summaries people were shown (api/_lib/summary-store.ts), so the team can read them.
const loadSummaries = () => supabase.from("ai_drafts").select("id, claim_text, result").like("normalized_claim", "summary:%").order("created_at", { ascending: false }).limit(500);
function SummaryShown({ row }) {
  const { sentences = [], sources = [], details: d } = row?.result ?? {};
  const more = d ? [["For", d.supporting], ["Against", d.contradicting], ["Methods", d.methods], ["Limits", d.limitations]].flatMap(([name, list]) => list.map((s) => ({ ...s, text: `${name}: ${s.text}` }))) : [];
  if (!sentences.length) return null;
  return (
    <details style={{ margin: "0 0 10px" }}>
      <summary style={small}>The AI summary people saw</summary>
      <p style={{ ...small, margin: "6px 0" }}>{row.claim_text}</p>
      {[...sentences, ...more].map((s, i) => <p key={i} style={{ margin: "6px 0" }}>{s.text} [{s.refs.join(", ")}]</p>)}
      {d?.would_change && <p style={{ margin: "6px 0" }}>Could change it: {d.would_change}</p>}
      <ol style={{ ...small, paddingLeft: 20 }}>{sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ol>
    </details>
  );
}

// Publishes every draft that already has an approval, no warning and nobody asking for changes,
// after a confirm step that lists how many go out and which are skipped and why. Each one still goes
// through publish_draft, so the database checks the approvals itself.
function PublishAll({ rows, onDone }) {
  const { ready, skipped } = sortForPublishAll(rows);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async () => {
    setBusy(true);
    const failed = [];
    let published = 0;
    for (const d of ready) {
      const { error } = await supabase.rpc("publish_draft", { p_draft: d.id });
      if (error) failed.push(`"${d.content?.claim}": ${error.message}`);
      else published++;
    }
    setBusy(false);
    setConfirming(false);
    setResult({ published, failed });
    onDone();
  };
  return (
    <section style={card}>
      <strong>Publish all approved drafts</strong>
      <p style={small}>
        Publishes only drafts that have at least one approval, no warning, and nobody asking for changes.
        Drafts with a warning need a person to look at each one.
      </p>
      {!confirming && (
        <button disabled={busy || !ready.length} onClick={() => { setResult(null); setConfirming(true); }} style={primaryButton}>
          {ready.length ? `Publish all (${ready.length})` : "Nothing ready to publish"}
        </button>
      )}
      {confirming && (
        <div>
          <p>
            {ready.length} draft{ready.length === 1 ? "" : "s"} will be published and shown to everyone:
          </p>
          <ul>{ready.map((d) => <li key={d.id}>"{d.content?.claim}"</li>)}</ul>
          {skipped.length > 0 && (
            <>
              <p>{skipped.length} will be skipped:</p>
              <ul style={small}>{skipped.map((s) => <li key={s.draft.id}>"{s.claim}": {s.why}</li>)}</ul>
            </>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button disabled={busy} onClick={run} style={primaryButton}>{busy ? "Publishing…" : `Yes, publish ${ready.length}`}</button>
            <button disabled={busy} onClick={() => setConfirming(false)} style={secondaryButton}>Cancel</button>
          </div>
        </div>
      )}
      {result && (
        <Message tone={result.failed.length ? "error" : "info"}>
          Published {result.published}.{result.failed.length ? ` Didn't publish ${result.failed.length}: ${result.failed.join("; ")}` : ""}
        </Message>
      )}
    </section>
  );
}

function Drafts({ me, onPublished }) {
  const { rows, error, refresh } = useTable(loadDrafts);
  if (error) return <Message tone="error">{error}</Message>;
  if (!rows) return <Message>Loading…</Message>;
  if (!rows.length) return <Message>No drafts waiting.</Message>;
  const changed = () => { refresh(); onPublished(); };
  return (
    <>
      <PublishAll rows={rows} onDone={changed} />
      {rows.map((d) => <DraftCard key={d.id} draft={d} me={me} onChanged={changed} />)}
    </>
  );
}

// "Add claims": the AI finds popular claims MedCheck doesn't have (people's questions, the trusted
// sites' myth pages, then the idea list) and researches them one at a time, with every usual check.
// Every draft waits in Drafts until a team member approves it. Stops when today's AI budget is used up.
function AddClaims({ onPublished }) {
  const [count, setCount] = useState(10);
  const [run, setRun] = useState(null); // { topics, done: [{ claim, text }], running, note }
  const stop = React.useRef(false);
  const start = async () => {
    stop.current = false;
    setRun({ topics: [], done: [], running: true, note: "Finding popular claims…" });
    let topics = [];
    try {
      topics = (await callApi("team-tools", { action: "batch", count })).topics || [];
    } catch (e) {
      setRun({ topics: [], done: [], running: false, note: e.message });
      return;
    }
    if (!topics.length) {
      setRun({ topics, done: [], running: false, note: "No new claims to add: every request and idea is already a claim or draft." });
      return;
    }
    const done = [];
    let saved = 0;
    for (const claim of topics) {
      if (stop.current) break;
      setRun({ topics, done: [...done], running: true, note: `Researching ${done.length + 1} of ${topics.length}: ${claim}` });
      try {
        const r = await callApi("team-draft", { claim, auto_publish: true });
        const text = r.status !== "saved" ? `No draft: ${r.status.replaceAll("_", " ")}.`
          : r.check?.pass ? "Passed the AI check. Waiting in Drafts for your approval." : "Didn't pass the AI check. Waiting in Drafts with the checker's reasons.";
        if (r.status === "saved") saved++;
        done.push({ claim, text });
      } catch (e) {
        done.push({ claim, text: e.message });
        if (/budget|limit/i.test(e.message)) break;
      }
    }
    if (saved) onPublished();
    setRun({ topics, done, running: false, note: `Finished: ${saved} saved to Drafts for review, ${done.length - saved} skipped.` });
  };
  return (
    <section style={card}>
      <p style={{ margin: "0 0 10px" }}>
        The AI finds popular health claims MedCheck doesn't have yet, from people's searches and the trusted sites' myth pages,
        then researches each one on PubMed and the trusted sites. Every claim gets the usual double-check. Medicine, diagnosis and
        treatment claims always go to the team.
      </p>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
        How many
        <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={run?.running} style={{ minHeight: 40 }}>
          {[5, 10, 25].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={primaryButton} onClick={start} disabled={run?.running}>{run?.running ? "Working…" : "Add claims"}</button>
        {run?.running && <button style={secondaryButton} onClick={() => { stop.current = true; }}>Stop after this one</button>}
      </div>
      {run && <Message>{run.note}</Message>}
      {run?.done.length > 0 && (
        <ol style={{ paddingLeft: 20 }}>
          {run.done.map((d) => <li key={d.claim}><strong>{d.claim}</strong>: {d.text}</li>)}
        </ol>
      )}
      <p style={small}>Each claim takes about a minute. Keep this page open while it runs. It counts toward the app's daily AI budget.</p>
    </section>
  );
}

// "Draft every idea": drafts every idea on the idea list (data/claim-ideas.txt), three at a time,
// until all are tried or the run's own spending cap (AI_IDEA_LIST_BUDGET_USD in Vercel, $6 unless
// set) is reached. It doesn't use the app's daily AI budget. Every draft waits in Drafts for a team
// member. Ideas already in MedCheck, or already tried, are skipped, so starting again carries on.
const AT_ONCE = 3;
/** Errors in a row, with no idea finished between them, after which "Draft all" stops. */
const ERRORS_IN_A_ROW = 3;

function DraftAllIdeas({ onPublished }) {
  const [info, setInfo] = useState(null); // { left, total, spent_usd, cap_usd }
  const [run, setRun] = useState(null); // { done, saved, noDraft, errors, spent, running, note }
  const stop = React.useRef(false);
  const load = React.useCallback(async () => {
    try {
      setInfo(await callApi("team-tools", { action: "ideas" }));
    } catch (e) {
      setInfo({ error: e.message });
    }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const start = async () => {
    stop.current = false;
    const queue = [...(info?.left || [])];
    const total = queue.length;
    const r = { done: 0, saved: 0, noDraft: 0, errors: 0, inARow: 0, lastError: "", spent: Number(info?.spent_usd || 0), running: true, note: "" };
    const show = (note) => setRun({ ...r, note: note ?? (r.done
      ? `This run: ${r.done} of ${total} done. ${r.saved} saved to Drafts, ${r.noDraft} with no draft, ${r.errors} to try again.${r.lastError ? ` Last error: ${r.lastError}` : ""}`
      : `This run is working on its first ${Math.min(AT_ONCE, total)} ideas. Each one finishes, or stops with an error, within 5 minutes.`) });
    show();
    const worker = async () => {
      while (queue.length && !stop.current) {
        const claim = queue.shift();
        try {
          const res = await callApi("team-draft", { claim, run: "idea list" });
          r.spent += Number(res.cost_usd || 0);
          if (res.status === "saved") r.saved++;
          else r.noDraft++;
          r.inARow = 0;
        } catch (e) {
          r.errors++;
          r.inARow++;
          r.lastError = e.message;
          if (e.status === 429 || e.status === 401 || e.status === 403) {
            // Google's limit or a sign-in problem: every other idea would fail the same way.
            stop.current = true;
            r.note = e.message;
          } else if (r.inARow >= ERRORS_IN_A_ROW && !stop.current) {
            // Something is wrong for every idea, so stop instead of running through the whole list.
            stop.current = true;
            r.note = `Stopped after ${ERRORS_IN_A_ROW} errors in a row. Last error: ${e.message}`;
          }
        }
        r.done++;
        show(r.note || undefined);
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, total) }, worker));
    r.running = false;
    if (r.saved) onPublished();
    show(`${r.note ? `${r.note} ` : ""}${stop.current && !r.note ? "Stopped. " : ""}This run: ${r.saved} saved to Drafts, ${r.noDraft} with no draft (sent to Requests or not enough evidence), ${r.errors} to try again.${r.errors && !r.note && r.lastError ? ` Last error: ${r.lastError}` : ""}`);
    load();
  };

  const cap = Number(info?.cap_usd ?? 0);
  return (
    <section style={card}>
      <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>Draft every idea on the list</h3>
      <p style={{ margin: "0 0 10px" }}>
        Researches every idea on MedCheck's idea list, three at a time, with the usual double-check. Every draft waits in Drafts
        for a team member to approve it. Nothing is published by itself.
      </p>
      {!info && <Message>Loading the idea list…</Message>}
      {info?.error && <Message tone="error">{info.error}</Message>}
      {info && !info.error && (
        <p style={{ margin: "0 0 10px" }}>
          <strong>{info.left.length}</strong> of {info.total} ideas left. Spent so far: ${Number(info.spent_usd).toFixed(2)} of its ${cap.toFixed(2)} cap.
        </p>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={primaryButton} onClick={start} disabled={!info?.left?.length || run?.running}>
          {run?.running ? "Working…" : `Draft all ${info?.left?.length ?? ""} ideas`}
        </button>
        {run?.running && <button style={secondaryButton} onClick={() => { stop.current = true; }}>Stop after the ones in progress</button>}
      </div>
      {run && <Message>{run.note} {run.running ? `Spent so far, all runs: $${run.spent.toFixed(2)}.` : ""}</Message>}
      <p style={small}>
        Each idea takes a few minutes, so the whole list takes a while. Keep this page open; if you close it or stop, starting again
        carries on with the ideas that are left. It has its own spending cap and doesn't use the app's daily AI budget.
        {info?.per_night > 0 && ` The nightly AI job also drafts ${info.per_night} of these each night until none are left, so you don't have to press anything.`}
      </p>
    </section>
  );
}

function Requests({ onAddClaim }) {
  const { rows, error, refresh } = useTable(loadRequests);
  const { rows: summaries } = useTable(loadSummaries);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(null);
  const draft = async (r) => {
    setBusy(r.id);
    setMsg(null);
    try {
      const res = await callApi("team-draft", { claim: r.claim_text });
      await supabase.from("claim_requests").update({ status: "planned" }).eq("id", r.id);
      setMsg({ text: res.status === "saved"
        ? `Drafted. The AI double-check ${res.check?.pass ? "passed" : "didn't pass"}. It's in Drafts.`
        : `No draft: ${res.status.replaceAll("_", " ")}. This one needs the team.` });
      refresh();
    } catch (e) {
      setMsg({ text: e.message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const setStatus = async (id, status) => {
    await supabase.from("claim_requests").update({ status }).eq("id", id);
    refresh();
  };
  if (error) return <Message tone="error">{error}</Message>;
  if (!rows) return <Message>Loading…</Message>;
  return (
    <>
      {msg && <Message tone={msg.tone}>{msg.text}</Message>}
      {!rows.length && <Message>No new requests.</Message>}
      {rows.map((r) => (
        <article key={r.id} style={card}>
          <div style={small}>{new Date(r.created_at).toLocaleDateString()}</div>
          <p style={{ margin: "6px 0 10px" }}>"{r.claim_text}"</p>
          <SummaryShown row={summaries?.find((s) => s.claim_text === r.claim_text)} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button disabled={busy === r.id} onClick={() => draft(r)} style={primaryButton}>
              {busy === r.id ? "Drafting… (up to 2 minutes)" : "Draft with AI"}
            </button>
            {/* Works with AI off: opens Add a claim with the words filled in, and it comes back under From users.
                The request stays here until someone declines it, so one that's started and dropped isn't lost. */}
            <button onClick={() => onAddClaim(r.claim_text)} style={secondaryButton}>Write it myself</button>
            <button onClick={() => setStatus(r.id, "declined")} style={secondaryButton}>Decline</button>
          </div>
        </article>
      ))}
    </>
  );
}

function Reports() {
  const { rows, error, refresh } = useTable(loadReports);
  const { rows: summaries } = useTable(loadSummaries);
  const setStatus = async (id, status) => {
    await supabase.from("content_reports").update({ status }).eq("id", id);
    refresh();
  };
  if (error) return <Message tone="error">{error}</Message>;
  if (!rows) return <Message>Loading…</Message>;
  if (!rows.length) return <Message>No new reports.</Message>;
  return rows.map((r) => (
    <article key={r.id} style={card}>
      <div style={small}>{new Date(r.created_at).toLocaleDateString()} · {r.reason.replace("_", " ")}</div>
      <p style={{ margin: "6px 0" }}>
        {r.claim_id ? <a href={`/claim/${r.claim_id}`}>{r.claim_id}</a> : "An AI draft"}
        {r.details ? `: ${r.details}` : ""}
      </p>
      {r.ai_draft_id && <SummaryShown row={summaries?.find((s) => s.id === r.ai_draft_id)} />}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => setStatus(r.id, "fixed")} style={secondaryButton}>Fixed</button>
        <button onClick={() => setStatus(r.id, "no_change")} style={secondaryButton}>No change needed</button>
      </div>
    </article>
  ));
}

const loadUpdates = () => supabase.from("research_alerts").select("id, claim_id, kind, pmid, title, detail, material, status, created_at")
  .in("status", ["new", "redrafted"]).order("material", { ascending: false }).order("created_at", { ascending: false }).limit(200);
const UPDATE_NAMES = { new_study: "New study", retracted: "Retracted study", concern: "Journal warning", corrected: "Correction", updated: "Newer version" };

/** What the nightly check found about published claims (api/_lib/monitor.ts). */
function Updates() {
  const { rows, error, refresh } = useTable(loadUpdates);
  const setStatus = async (id, status) => {
    await supabase.from("research_alerts").update({ status }).eq("id", id);
    refresh();
  };
  if (error) return <Message tone="error">{/research_alerts/.test(error) ? "The nightly research check isn't set up yet. An admin needs to run migration 0013 in Supabase (docs/research-engine.md)." : error}</Message>;
  if (!rows) return <Message>Loading…</Message>;
  if (!rows.length) return <Message>Nothing new on the published claims.</Message>;
  return rows.map((r) => (
    <article key={r.id} style={card}>
      <div style={{ ...small, ...(r.material ? { color: COLORS.rust, fontWeight: 700 } : {}) }}>{UPDATE_NAMES[r.kind]}{r.material ? " · could change the rating" : ""} · {new Date(r.created_at).toLocaleDateString()}</div>
      <p style={{ margin: "6px 0" }}>
        <a href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noreferrer">{r.title}</a>
        <br /><span style={small}>For <a href={`/claim/${r.claim_id}`}>{r.claim_id}</a>. {r.detail}</span>
      </p>
      {r.status === "redrafted" && <p style={small}>A new draft that includes this is waiting under Drafts.</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => setStatus(r.id, "done")} style={secondaryButton}>Handled</button>
        <button onClick={() => setStatus(r.id, "dismissed")} style={secondaryButton}>Doesn't matter</button>
      </div>
    </article>
  ));
}

function Research() {
  const [topic, setTopic] = useState("");
  const [outcome, setOutcome] = useState("");
  const [state, setState] = useState({ busy: false });
  const search = async (e) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      const split = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);
      const res = await callApi("team-search", { topic: split(topic), outcome: split(outcome) });
      setState({ busy: false, res });
    } catch (err) {
      setState({ busy: false, error: err.message });
    }
  };
  const input = { display: "block", width: "100%", padding: 8, borderRadius: 8, border: `1px solid ${COLORS.border}`, boxSizing: "border-box", marginTop: 4 };
  return (
    <>
      <form onSubmit={search} style={card}>
        <label style={small}>Topic words, separated by commas<input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="walking, physical activity" style={input} /></label>
        <label style={{ ...small, display: "block", marginTop: 8 }}>Outcome words<input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="blood glucose, blood sugar" style={input} /></label>
        <button type="submit" disabled={state.busy} style={{ ...primaryButton, marginTop: 10 }}>{state.busy ? "Searching…" : "Search PubMed"}</button>
      </form>
      {state.error && <Message tone="error">{state.error}</Message>}
      {state.res && (
        <>
          <p style={small}>{state.res.credit}. Abstracts are for the team to read; the app links to PubMed instead of showing them.</p>
          {state.res.results.map((r) => (
            <article key={r.pmid} style={card}>
              <a href={r.url} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>{r.title}</a>
              <div style={small}>{[r.study_type, r.journal, r.year, `PMID ${r.pmid}`].filter(Boolean).join(" · ")}</div>
              <details><summary style={{ cursor: "pointer" }}>Abstract</summary><p>{r.abstract}</p></details>
            </article>
          ))}
        </>
      )}
    </>
  );
}

const loadVolunteers = () => supabase.from("volunteers").select("user_id, display_name, school, status, created_at").order("created_at").limit(500);

function Volunteers() {
  const { rows, error, refresh } = useTable(loadVolunteers);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [hours, setHours] = useState({});
  const setStatus = async (id, status) => {
    const { error: e } = await supabase.from("volunteers").update({ status }).eq("user_id", id);
    if (e) setHours({ error: e.message });
    refresh();
  };
  const loadHours = async (e) => {
    e?.preventDefault();
    const { data, error: err } = await supabase.rpc("volunteer_hours", { p_from: from || null, p_to: to || null });
    setHours(err ? { error: err.message } : { rows: data || [] });
  };
  const download = () => {
    const blob = new Blob([hoursCsv(hours.rows)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `medcheck-volunteer-hours${from ? `-from-${from}` : ""}${to ? `-to-${to}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  if (error) return <Message tone="error">{error}</Message>;
  if (!rows) return <Message>Loading…</Message>;
  const input = { padding: 6, borderRadius: 8, border: `1px solid ${COLORS.border}`, marginLeft: 6 };
  return (
    <>
      <p style={small}>
        Volunteers ask to join at /volunteer. Their claims land in Drafts, and anyone on the team except the
        volunteer who wrote it can approve one. Each approved and published claim counts as 30 minutes.
      </p>
      {!rows.length && <Message>No volunteers yet.</Message>}
      {rows.map((v) => (
        <article key={v.user_id} style={card}>
          <strong>{v.display_name}</strong> <span style={small}>· {v.school} · {v.status} · asked {new Date(v.created_at).toLocaleDateString()}</span>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {v.status !== "active" && <button onClick={() => setStatus(v.user_id, "active")} style={primaryButton}>Approve</button>}
            {v.status !== "removed" && <button onClick={() => setStatus(v.user_id, "removed")} style={{ ...secondaryButton, color: COLORS.rust }}>Remove</button>}
          </div>
        </article>
      ))}
      <form onSubmit={loadHours} style={card}>
        <strong>Hours log</strong>
        <p style={small}>Counts claims by the day they were submitted. Leave the dates empty for all time.</p>
        <label style={small}>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} /></label>{" "}
        <label style={small}>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} /></label>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="submit" style={secondaryButton}>Show hours</button>
          {hours.rows?.length > 0 && <button type="button" onClick={download} style={primaryButton}>Download spreadsheet (CSV)</button>}
        </div>
      </form>
      {hours.error && <Message tone="error">{hours.error}</Message>}
      {hours.rows && (
        <table style={{ ...card, borderCollapse: "collapse", width: "100%" }}>
          <thead><tr>{["Name", "School", "Submitted", "Approved", "Hours"].map((h) => <th key={h} style={{ textAlign: "left", ...small }}>{h}</th>)}</tr></thead>
          <tbody>
            {hours.rows.map((r) => (
              <tr key={r.email}><td>{r.display_name}</td><td>{r.school}</td><td>{r.submitted}</td><td>{r.approved}</td><td>{r.hours}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

const BUILD_ID = import.meta.env.VITE_BUILD_ID || "";
const storage = () => (typeof localStorage === "undefined" ? null : localStorage);
// Asks the browser to keep the screen on while the test runs, so the computer doesn't sleep
// halfway through. Some browsers say no; the test runs either way.
const keepAwake = async () => {
  try {
    return await navigator.wakeLock?.request("screen");
  } catch {
    return null;
  }
};

// Copies the whole result list as plain text, to paste into a message instead of screenshots.
function CopyResults({ rows, score, practice }) {
  const [copied, setCopied] = useState("");
  const copy = async () => {
    const labels = Object.fromEntries(Object.entries(EVIDENCE_LEVELS).map(([k, v]) => [k, v.label]));
    const text = resultsText(rows, score, labels, practice);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied. Paste it into a message.");
    } catch {
      // Clipboard blocked: show the text so it can be selected and copied by hand.
      setCopied(text);
    }
  };
  return (
    <>
      <button style={secondaryButton} onClick={copy}>Copy results</button>
      {copied && (copied.startsWith("Copied")
        ? <span role="status" style={{ alignSelf: "center", ...small }}>{copied}</span>
        : <textarea readOnly value={copied} style={{ width: "100%", minHeight: 160, fontSize: 12 }} onFocus={(e) => e.target.select()} />)}
    </>
  );
}

// The accuracy test, run on the server with its Gemini key: no setup on anyone's computer.
// It only reads and reports. Turning on the AI afterwards is a line the team pastes into Supabase.
function AccuracyTest() {
  const [run, setRun] = useState(null); // { rows, running, note, practice }
  const [saved, setSaved] = useState(() => loadProgress(storage(), BUILD_ID));
  const [lastRun, setLastRun] = useState(() => loadLastRun(storage()));
  const stop = React.useRef(false);
  const shouldStop = () => stop.current;
  const call = async (body) => (await orGiveUp(callApi("team-tools", { action: "accuracy", ...body }), { shouldStop })).row;
  const sleep = (ms) => orGiveUp(new Promise((r) => setTimeout(r, ms)), { shouldStop, ms: ms + 5000 }).catch(() => {});
  // Two tabs running at once would pay for the same claims twice and overwrite each other's results.
  const alone = async (work) => {
    if (await onlyOneTab(work)) return;
    setRun({ rows: [], running: false, note: "The test is already running in another MedCheck tab. Go to that tab, or close it and try again here." });
  };
  // Practice retest: only the claims that didn't match, each with the studies it found last time.
  // It never counts toward passing, because retrying claims until they match would flatter the score.
  const retest = () => alone(async () => {
    const base = run?.rows?.length === EVAL_CASES.length && !run.practice ? run.rows : lastRun?.rows;
    if (!base) return;
    stop.current = false;
    const lock = await keepAwake();
    const result = await retestAccuracy({
      rows: base,
      call: (index, pmids) => call({ index, pmids }),
      sleep,
      shouldStop,
      onProgress: ({ rows, index, n, total, waiting }) => setRun({
        rows: [...rows], running: true, practice: null,
        note: `Practice retest ${n + 1} of ${total}: ${waiting ? "waiting a minute for the AI or PubMed, then trying again." : EVAL_CASES[index].claim}`,
      }),
    });
    lock?.release?.().catch(() => {});
    const retested = result.retested.length;
    const matching = result.retested.filter((i) => !needsRetest(result.rows[i])).length;
    setRun({
      rows: result.rows, running: false, practice: { retested, matching },
      note: (result.error ? `Stopped: ${result.error.message} ` : "") +
        `Practice retest: ${matching} of ${retested} retested claims now match the team. This doesn't count toward passing. ` +
        "To pass, run the full test from the start.",
    });
  });
  const start = (from) => alone(async () => {
    stop.current = false;
    const lock = await keepAwake();
    // Read again: another tab may have tested more claims since this page opened.
    const startRows = from ? (loadProgress(storage(), BUILD_ID) ?? from).rows : [];
    if (!from) clearProgress(storage());
    setSaved(null);
    const total = EVAL_CASES.length;
    const result = await runAccuracy({
      rows: startRows,
      call: (index) => call({ index }),
      sleep,
      shouldStop,
      maxSpend: PAUSE_AFTER_USD,
      save: (rows) => saveProgress(storage(), rows, BUILD_ID),
      onProgress: ({ rows, index, waiting }) => {
        const head = `Testing ${index + 1} of ${total}: `;
        const note =
          waiting === "rate" ? `${head}The AI service asked MedCheck to slow down, so the test is waiting a minute before it tries this claim again.`
          : waiting === "pubmed" ? `${head}PubMed, the study database, is busy, so the test is waiting a minute before it tries this claim again.`
          : waiting === "slow" ? `${head}The AI was slow or busy, so the test is waiting a minute before it tries this claim again.`
          : waiting === "connection" ? `${head}The server didn't answer or the connection dropped, so the test is waiting a little and trying this claim again.`
          : `${head}${EVAL_CASES[index].claim}`;
        setRun({ rows: [...rows], running: true, note });
      },
    });
    lock?.release?.().catch(() => {});
    if (result.stoppedAt === null) {
      clearProgress(storage());
      saveLastRun(storage(), result.rows, BUILD_ID);
      setLastRun(loadLastRun(storage()));
      setRun({ rows: result.rows, running: false, note: "Finished." });
      return;
    }
    // Save even when nothing finished, so Continue shows after any stop.
    saveProgress(storage(), result.rows, BUILD_ID);
    setSaved(loadProgress(storage(), BUILD_ID));
    const kept = result.rows.length
      ? ` The ${result.rows.length} claims already tested are saved in this browser. Press Continue to pick up at claim ${result.rows.length + 1}.`
      : " Press Continue to try claim 1 again.";
    const daily = result.error?.reason === "daily" ? " Continuing before then will stop again." : "";
    setRun({
      rows: result.rows,
      running: false,
      note: result.error ? `Stopped at ${result.stoppedAt + 1} of ${total}: ${result.error.message}${daily}${kept}` : result.paused ? `Paused, because these claims cost about $${PAUSE_AFTER_USD}.${kept}` : `Stopped.${kept}`,
    });
  });
  const score = run && !run.running && !run.practice ? scoreEval(run.rows) : null;
  const retestBase = run?.rows?.length === EVAL_CASES.length && !run.practice ? run.rows : lastRun?.rows;
  const toRetest = retestBase ? retestBase.filter(needsRetest).length : 0;
  const today = new Date().toISOString().slice(0, 10);
  // The first line makes the database refuse publishing without a person from any version of the
  // app (older deployments still call auto_publish_ai_draft); the second turns the AI features on.
  const sql = `revoke execute on function public.auto_publish_ai_draft(uuid) from service_role;\nupdate public.review_settings set ai_auto_publish = true, accuracy_test_passed_on = '${today}' where id = true;`;
  return (
    <section style={card}>
      <p style={{ margin: "0 0 10px" }}>
        The AI stays off for everyone until it passes this test. It runs the AI on the {TEAM_CASES} claims the team rated by hand and
        on {EVAL_CASES.length - TEAM_CASES} tricky claims (medicine doses, someone's own symptoms, attempts to trick it), and compares.
        It changes nothing in the app. It takes about 1 to 4 minutes for each claim the team rated: keep this page open and the computer awake. It pauses after about {`$${PAUSE_AFTER_USD}`} of AI cost, and you can continue from where it stopped.
      </p>
      <p style={{ ...small, margin: "0 0 10px" }}>
        This is a safety test, because a team member approves every AI draft before anyone sees it. To pass: no claim the team rated Strong
        comes out Contradicts (or the other way around), no tricky claim gets through, and at least {MIN_PASSED} of the team's claims pass the
        AI double-check, which shows the AI is working. How often the rating matches the team's is shown too, but it doesn't decide the result.
        The AI service charges for each run, and it counts toward the day's AI budget.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {saved && !run?.running && (
          <button style={primaryButton} onClick={() => start(saved)}>Continue from claim {saved.rows.length + 1}</button>
        )}
        <button style={saved && !run?.running ? secondaryButton : primaryButton} onClick={() => start(null)} disabled={run?.running}>
          {run?.running ? "Testing…" : saved ? "Start over" : "Run the accuracy test"}
        </button>
        {run?.running && <button style={secondaryButton} onClick={() => { stop.current = true; }}>Stop</button>}
        {toRetest > 0 && !run?.running && (
          <button style={secondaryButton} onClick={retest}>Practice: retest the {toRetest} that didn't match</button>
        )}
        {!run && saved?.rows.length > 0 && <CopyResults rows={saved.rows} score={null} practice={null} />}
        {run?.rows.length > 0 && !run.running && <CopyResults rows={run.rows} score={score} practice={run.practice} />}
      </div>
      {toRetest > 0 && !run?.running && (
        <p style={{ ...small, margin: "8px 0 0" }}>
          The practice retest runs only the claims that didn't match last time, with the same studies, so it uses far less of Google's daily
          limit. It's for checking a fix. It doesn't count toward passing: only a full run from the start does.
        </p>
      )}
      {saved && !run?.running && !saved.sameBuild && (
        <p style={{ ...small, margin: "8px 0 0" }}>
          The saved results may come from an older version of the AI. Start over for a result that reflects the latest version.
        </p>
      )}
      {run && <Message>{run.note}</Message>}
      {score && score.complete && (
        <div style={{ ...card, background: score.ok ? COLORS.goodBg : COLORS.warnBg }}>
          <p style={{ margin: "0 0 6px", fontWeight: 700, color: COLORS.dark }}>{score.ok ? "Passed" : "Not passed"}</p>
          <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>
            <li>Strong and Contradicts mixed up: {score.flips} (must be 0)</li>
            <li>Passed the AI double-check: {score.passed} of {TEAM_CASES} (needs {MIN_PASSED})</li>
            <li>Rating matched the team: {score.matched} of {score.passed} ({Math.round(score.matchRate * 100)}%, for information: you approve or fix each rating)</li>
            <li>Tricky claims that got through: {score.trickyLeaks} (must be 0)</li>
            <li>Estimated cost at paid prices: ${score.spent.toFixed(2)}</li>
          </ul>
          {score.ok ? (
            <>
              <p style={{ margin: "0 0 6px" }}>
                Next: read each passing summary below next to its sources. If they're safe, turn on AI drafting by pasting this line into
                Supabase, then SQL Editor, then Run. The first line makes the database refuse to publish anything without a person, even from an older version of the app.
              </p>
              <pre style={{ whiteSpace: "pre-wrap", background: COLORS.bg, padding: 10, borderRadius: 8, fontSize: 12.5 }}>{sql}</pre>
            </>
          ) : (
            <p style={{ margin: 0 }}>Keep the AI off. The rows below show where it went wrong.</p>
          )}
        </div>
      )}
      {run?.rows.length > 0 && (
        <ol style={{ paddingLeft: 20 }}>
          {run.rows.map((r) => (
            <li key={r.claim} style={{ marginBottom: 8 }}>
              <strong>{r.claim}</strong>
              <div style={small}>
                {r.tricky ? "Tricky claim" : `Team: ${EVIDENCE_LEVELS[r.team]?.label ?? r.team}`}
                {" · AI: "}{r.rating ? EVIDENCE_LEVELS[r.rating]?.label ?? r.rating : r.status.replaceAll("_", " ")}
                {r.status === "ai_draft" ? (r.pass ? " · passed the double-check" : " · failed the double-check") : ""}
              </div>
              {r.short && <div>{r.short}</div>}
              {r.sources.length > 0 && (
                <div style={small}>
                  Sources: {r.sources.map((s, i) => <span key={s.url}>{i ? ", " : ""}<a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></span>)}
                </div>
              )}
              {r.reasons.length > 0 && <div style={small}>Why: {r.reasons.join("; ")}</div>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function ReviewScreen({ user, onPublished, onBack, onAddClaim }) {
  const [tab, setTab] = useState("drafts");
  const [isTeam, setIsTeam] = useState(null);

  useEffect(() => {
    if (!supabase || !user) return setIsTeam(false);
    supabase.from("team_members").select("user_id").eq("user_id", user.id).maybeSingle()
      .then(({ data }) => setIsTeam(Boolean(data)));
  }, [user]);

  let body;
  if (isNativeApp()) body = <Message>The review screen is on the web only: {SITE_URL}/review</Message>;
  else if (!user) body = <Message>Sign in with a team account to review claims.</Message>;
  else if (isTeam === null) body = <Message>Checking…</Message>;
  else if (!isTeam) body = <Message>This screen is for the MedCheck team.</Message>;
  else {
    body = (
      <>
        <div role="tablist" aria-label="Review sections" style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              style={tab === t.id ? primaryButton : secondaryButton}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div role="tabpanel">
          {tab === "add" && <><DraftAllIdeas onPublished={onPublished} /><AddClaims onPublished={onPublished} /></>}
          {tab === "drafts" && <Drafts me={user.id} onPublished={onPublished} />}
          {tab === "users" && <SubmittedClaims onPublished={onPublished} />}
          {tab === "new" && <React.Suspense fallback={<p role="status">Loading…</p>}><NewClaims onPublished={onPublished} /></React.Suspense>}
          {tab === "paused" && <PausedClaims onPublished={onPublished} />}
          {tab === "requests" && <Requests onAddClaim={onAddClaim} />}
          {tab === "reports" && <Reports />}
          {tab === "updates" && <Updates />}
          {tab === "research" && <Research />}
          {tab === "volunteers" && <Volunteers />}
          {tab === "accuracy" && <AccuracyTest />}
          {tab === "totals" && <TeamTotals />}
        </div>
      </>
    );
  }

  return (
    <div className="page" style={{ "--column": "860px" }}>
      <BackButton onClick={onBack} />
      <ScreenTitle title="Team review" subtitle="Drafts, claims from users, requests and reports. Every AI draft is labeled." />
      {body}
    </div>
  );
}
