// Review > From users: claims people added with their own rating and sources (src/screens/AddClaimScreen.jsx).
// The team reads the sources, writes the answer, picks the rating and approves, or rejects it.
// Nothing is published until someone taps Approve and publish. Below the claims, each sender's approved
// claims are listed together for volunteer hours. Names are for the team only.
import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { approveSubmission, editedContent, hoursFor, isSubmission, missingParts, peopleFrom, saveSubmission } from "./lib/submitted-claims.js";
import { MINUTES_PER_APPROVED_CLAIM, csv } from "./lib/volunteer-form.js";
import { summaryContradictsRating } from "./lib/rating-check.js";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { FIELDS, card, field, small } from "./PausedClaims.jsx";
import { COLORS, RatingBadge, SANS, primaryButton, secondaryButton } from "./ui.jsx";

const load = () => supabase.from("claim_drafts").select("id, claim_id, content, origin, status, created_at")
  .eq("origin", "request").eq("status", "in_review").order("created_at").limit(100);

function SubmissionCard({ draft, onDone, onPublished, onSaved }) {
  const c = draft.content;
  const [edits, setEdits] = useState(() => ({ ...c, verdict: c.submission.team_rated ? c.verdict : "" }));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const now = editedContent(c, edits);
  const missing = missingParts(now);
  const warning = now.verdict && now.short ? summaryContradictsRating(now.short, now.verdict, { claim: now.claim }) : null;
  const set = (part, value) => setEdits((e) => ({ ...e, [part]: value }));
  const setSource = (i, part, value) => set("sources", edits.sources.map((s, n) => (n === i ? { ...s, [part]: value } : s)));

  const act = async (fn) => {
    setBusy(true);
    setMsg(null);
    try { await fn(); } catch (e) { setMsg({ text: e.message || String(e), bad: true }); } finally { setBusy(false); }
  };
  const save = () => act(async () => { await saveSubmission(supabase, draft, now); onSaved({ ...draft, content: now }); setMsg({ text: "Saved. It's still waiting for approval." }); });
  const approve = () => act(async () => {
    const out = await approveSubmission(supabase, draft, now);
    if (!out.published) { onSaved({ ...draft, content: now }); return setMsg({ text: out.message }); }
    onDone(draft, out.message);
    onPublished();
  });
  const reject = () => act(async () => {
    const { error } = await supabase.from("claim_drafts").update({ status: "rejected" }).eq("id", draft.id).eq("status", "in_review");
    if (error) throw error;
    onDone(draft, "Rejected. It won't be published.", true);
  });

  return (
    <article style={card}>
      <div style={small}>From <strong>{c.submission.name || "someone who gave no name"}</strong>{c.submission.school ? `, ${c.submission.school}` : ""} · {new Date(draft.created_at).toLocaleDateString()}</div>
      <h3 style={{ fontSize: 17, lineHeight: 1.35, margin: "4px 0 10px", color: COLORS.dark }}>"{c.claim}"</h3>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}><span>They rated it</span> <RatingBadge level={c.submission.rating} /></div>
      {c.submission.note && <p style={{ margin: "10px 0 0" }}><strong>What they say the sources show:</strong> {c.submission.note}</p>}
      <p style={{ margin: "12px 0 4px", fontWeight: 600 }}>Their sources</p>
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        {c.sources.map((s) => (
          <li key={s.url} style={{ marginBottom: 6 }}>
            <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span style={small}>{[s.study_type, s.publisher, s.year].filter(Boolean).join(" · ")}</span>
            {s.opened === false && <span style={{ ...small, display: "block", color: COLORS.rust }}>We couldn't open this page ourselves. Check that the link works.</span>}
          </li>
        ))}
      </ul>
      {open && (
        <div style={{ display: "grid", gap: 12, margin: "14px 0" }}>
          <label style={small}>The claim, as people will see it
            <textarea rows={2} maxLength={200} value={edits.claim} onChange={(e) => set("claim", e.target.value)} style={field} />
          </label>
          <label style={small}>Your rating
            <select value={edits.verdict} onChange={(e) => set("verdict", e.target.value)} style={{ ...field, minHeight: 44 }}>
              <option value="">Choose after reading the sources</option>
              {Object.entries(EVIDENCE_LEVELS).map(([id, l]) => <option key={id} value={id}>{l.label}</option>)}
            </select>
          </label>
          {FIELDS.map((f) => (
            <label key={f.id} style={small}>{f.label}
              <textarea rows={f.rows} value={edits[f.id] || ""} onChange={(e) => set(f.id, e.target.value)} style={field} />
            </label>
          ))}
          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
            <legend style={{ ...small, marginBottom: 6 }}>Sources people will see</legend>
            {edits.sources.map((s, i) => (
              <div key={i} style={{ paddingLeft: 12, borderLeft: `2px solid ${COLORS.border}` }}>
                <input aria-label={`Source ${i + 1} title`} placeholder="Title" value={s.title} onChange={(e) => setSource(i, "title", e.target.value)} style={field} />
                <input aria-label={`Source ${i + 1} link`} placeholder="https://" type="url" value={s.url} readOnly={Boolean(s.pmid)} onChange={(e) => setSource(i, "url", e.target.value)} style={field} />
                <button type="button" className="text-button" onClick={() => set("sources", edits.sources.filter((_, n) => n !== i))}>Remove source {i + 1}</button>
              </div>
            ))}
            <button type="button" className="text-button" onClick={() => set("sources", [...edits.sources, { title: "", publisher: null, year: null, url: "", pmid: null, study_type: null }])}>Add a source</button>
          </fieldset>
          {warning && <p style={{ margin: 0, fontWeight: 600, color: COLORS.rust }}>Rating and summary may not match: {warning}</p>}
          {missing.length > 0 && <p style={{ ...small, margin: 0 }}>Still needed: {missing.join(", ")}.</p>}
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
        {open ? (
          <>
            <button type="button" disabled={busy || missing.length > 0} onClick={approve} style={{ ...primaryButton, opacity: busy || missing.length ? 0.5 : 1 }}>Approve and publish</button>
            <button type="button" disabled={busy} onClick={save} style={secondaryButton}>Save for later</button>
          </>
        ) : <button type="button" onClick={() => setOpen(true)} style={primaryButton}>Write the answer</button>}
        <button type="button" disabled={busy} onClick={reject} style={{ ...secondaryButton, color: COLORS.rust }}>Reject</button>
      </div>
      {msg && <p role={msg.bad ? "alert" : "status"} style={{ margin: "10px 0 0", color: msg.bad ? COLORS.rust : COLORS.body }}>{msg.text}</p>}
    </article>
  );
}

const loadAll = async () => {
  const all = [];
  // The database returns at most 1,000 rows at a time.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("claim_drafts").select("id, claim_id, content, origin, status, created_at, created_by")
      .eq("origin", "request").order("created_at").order("id").range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
};

/** Each sender's approved claims and hours. The team sets how long a claim counts for. */
function People({ changed }) {
  const [drafts, setDrafts] = useState(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [minutes, setMinutes] = useState(String(MINUTES_PER_APPROVED_CLAIM));
  useEffect(() => { loadAll().then((d) => { setDrafts(d); setError(""); }, (e) => setError(e.message)); }, [changed]);
  const people = peopleFrom(drafts, { from, to });
  const each = Math.max(0, Number(minutes) || 0);
  const download = () => {
    const rows = people.map((p) => [p.name, p.school, p.sent, p.approved.length, hoursFor(p.approved.length, each), p.approved.map((a) => a.claim).join("; ")]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv([["Name", "School or club", "Claims sent", "Claims approved", "Hours", "Approved claims"], ...rows])], { type: "text/csv" }));
    a.download = "medcheck-added-claims-hours.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const box = { ...field, minHeight: 44 };
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 18, margin: "0 0 6px", color: COLORS.dark }}>People and volunteer hours</h2>
      <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>Only approved claims count. You decide how many minutes each one is worth. Names are never shown in the app, so share this list only with the club giving the hours.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10, marginBottom: 14 }}>
        <label style={small}>Minutes per claim<input type="number" min="0" max="600" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} style={box} /></label>
        <label style={small}>Sent from<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={box} /></label>
        <label style={small}>Sent up to<input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={box} /></label>
      </div>
      {error && <p role="alert" style={{ color: COLORS.rust }}>{error}</p>}
      {drafts && !people.length && <p style={small}>Nobody has added a claim{from || to ? " in these dates" : " yet"}.</p>}
      {people.map((p) => (
        <article key={p.id} style={card}>
          <strong style={{ fontSize: 16, color: COLORS.dark }}>{p.name || "No name given"}</strong>
          {p.school && <span style={small}> · {p.school}</span>}
          <div>{p.approved.length} approved of {p.sent} sent{p.waiting ? `, ${p.waiting} waiting` : ""} · <strong>{hoursFor(p.approved.length, each)} hours</strong></div>
          {p.approved.length > 0 && (
            <details>
              <summary style={{ cursor: "pointer", minHeight: 44, lineHeight: "44px", fontWeight: 600, color: COLORS.primary }}>Approved claims</summary>
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {p.approved.map((a) => <li key={a.id}><a href={`/claim/${a.claimId}`}>{a.claim}</a> <span style={small}>sent {new Date(a.sentAt).toLocaleDateString()}</span></li>)}
              </ul>
            </details>
          )}
        </article>
      ))}
      {people.length > 0 && <button type="button" onClick={download} style={secondaryButton}>Download spreadsheet (CSV)</button>}
    </section>
  );
}

export default function SubmittedClaims({ onPublished }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [last, setLast] = useState(null);
  const refresh = useCallback(async () => {
    const { data, error: e } = await load();
    setError(e ? e.message : "");
    if (!e) setRows((data || []).filter(isSubmission));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const done = (draft, message, canUndo = false) => {
    setLast({ draft, message, canUndo });
    setRows((list) => list.filter((r) => r.id !== draft.id));
  };
  const undo = async () => {
    const { error: e } = await supabase.from("claim_drafts").update({ status: "in_review" }).eq("id", last.draft.id).eq("status", "rejected");
    if (e) return setError(e.message);
    setLast(null);
    refresh();
  };

  if (error && !rows) return <p role="alert" style={{ fontFamily: SANS, color: COLORS.rust }}>{error}</p>;
  if (!rows) return <p role="status" style={{ fontFamily: SANS }}>Loading…</p>;
  return (
    <section style={{ fontFamily: SANS }}>
      <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
        {rows.length ? "Claims people added with their own rating and sources. Read the sources, write the answer in your own words, then approve or reject it." : "No claims from users are waiting."}
      </p>
      {last && (
        <p role="status" style={{ ...card, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <span><strong>{last.draft.content.claim}</strong>: {last.message}</span>
          {last.canUndo && <button type="button" onClick={undo} style={secondaryButton}>Undo</button>}
        </p>
      )}
      {error && <p role="alert" style={{ color: COLORS.rust }}>{error}</p>}
      {rows.map((r) => <SubmissionCard key={r.id} draft={r} onDone={done} onPublished={onPublished} onSaved={(d) => setRows((list) => list.map((x) => (x.id === d.id ? d : x)))} />)}
      <People changed={last} />
    </section>
  );
}
