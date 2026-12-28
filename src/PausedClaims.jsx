// Review > Paused claims: claims taken out of the app until a person has read them. Each one can be
// approved as it is, fixed and approved, or rejected. Nothing happens to a claim until someone taps.
import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { putBack, ratingConcern, sortPaused } from "./lib/paused-claims.js";
import { orderedSources } from "./lib/source-edit.js";
import { fixedParts, suggestionFor } from "./lib/bulk-approve.js";
import BulkApprove from "./BulkApprove.jsx";
import SourceEditor from "./SourceEditor.jsx";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { COLORS, LEVEL_COLORS, SANS, primaryButton, secondaryButton } from "./ui.jsx";

const PILES = [
  { id: "mismatch", label: "Rating may not match" },
  { id: "unclear", label: "Unclear" },
  { id: "other", label: "Others" },
];
export const FIELDS = [
  { id: "short", label: "One-line summary", rows: 3 },
  { id: "explanation", label: "What the evidence says", rows: 7 },
  { id: "limitations", label: "Limitations", rows: 4 },
  { id: "would_change", label: "What would change this conclusion", rows: 3 },
  { id: "caution", label: "Safety warning (optional)", rows: 2 },
];
const MIN_REASON = 20;
const PAGE = 10;
export const card = { background: COLORS.white, boxShadow: "var(--shadow)", borderRadius: 16, padding: 16, marginBottom: 12, fontFamily: SANS, fontSize: 14, lineHeight: 1.55, color: COLORS.body };
export const small = { fontSize: 12.5, color: COLORS.muted };
export const field = { display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: 10, borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.white, color: COLORS.dark, fontFamily: SANS, fontSize: 16, lineHeight: 1.45 };

const ADVICE = { approve: "approve it as it is", fix: "fix it, then approve", reject: "reject it" };

/** What Claude suggests for this claim and why, with the change it would make. */
function Suggestion({ row, s, onUse }) {
  return (
    <div style={{ margin: "12px 0", padding: 14, borderRadius: 12, background: COLORS.infoBg }}>
      <p style={{ margin: 0 }}><strong style={{ color: COLORS.dark }}>AI suggestion: {ADVICE[s.do]}.</strong> {s.why}</p>
      {s.judge && <p style={{ margin: "6px 0 0", fontWeight: 600, color: COLORS.rust }}>This one is a judgment call, so read the sources first.</p>}
      {s.do === "fix" && (
        <>
          <ul style={{ margin: "8px 0 10px", paddingLeft: 20 }}>
            {s.edits.verdict && <li>Rating: {EVIDENCE_LEVELS[s.edits.verdict].label}</li>}
            {s.edits.short && <li>Summary: {s.edits.short}</li>}
            {FIELDS.some((f) => f.id !== "short" && s.edits[f.id]) && <li>New text for: {FIELDS.filter((f) => f.id !== "short" && s.edits[f.id]).map((f) => f.label.replace(" (optional)", "").toLowerCase()).join(", ")}</li>}
            {s.remove && <li>Takes out {s.remove.length} of {row.sources.length} sources</li>}
            {(s.add || []).map((x) => <li key={x.url}>Adds <a href={x.url} target="_blank" rel="noreferrer">{x.title}</a></li>)}
          </ul>
          <button type="button" onClick={onUse} style={secondaryButton}>Use this fix</button>
        </>
      )}
    </div>
  );
}

const load = () => supabase.from("claims")
  .select("id, claim, aliases, verdict, short, explanation, limitations, would_change, caution, status, checked_by, sources(position, title, publisher, year, url, pmid, study_type)")
  .eq("status", "paused").order("claim");

async function retire(db, row) {
  const { error } = await db.from("claims").update({ status: "retired" }).eq("id", row.id).eq("status", "paused");
  if (error) throw error;
}

/** One claim to read, fix, approve or reject. `approveWith` and `rejectWith` say what the buttons do,
 * so New claims can use the same card for claims that aren't in the database yet. */
export function PausedCard({ row, onDone, onPublished, approveWith = putBack, rejectWith = retire, tag = "" }) {
  const [edits, setEdits] = useState(null);
  const [withdrawn, setWithdrawn] = useState([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suggestion = suggestionFor(row);
  const now = { ...row, ...edits };
  const concern = ratingConcern(now);
  const complete = ["short", "explanation", "limitations", "would_change"].every((f) => String(now[f] || "").trim());
  const hasWithdrawn = Boolean(edits?.sources.some((s) => withdrawn.includes(s.pmid)));
  const canApprove = complete && now.sources?.length > 0 && !hasWithdrawn && (!concern || note.trim().length >= MIN_REASON);

  const act = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };
  const approve = () => act(async () => {
    const out = await approveWith(supabase, row, edits || {}, note.trim());
    onDone(row, out.message);
    if (out.published) onPublished();
  });
  const reject = () => act(async () => {
    await rejectWith(supabase, row);
    onDone(row, "Rejected. It stays out of the app.", true);
  });

  return (
    <article style={card}>
      <h3 style={{ fontSize: 17, lineHeight: 1.35, margin: "0 0 6px", color: COLORS.dark }}>"{row.claim}"</h3>
      {tag && <p style={{ ...small, margin: "0 0 6px" }}>{tag}</p>}
      <div style={{ fontWeight: 700, color: LEVEL_COLORS[now.verdict]?.text }}>{EVIDENCE_LEVELS[now.verdict]?.label}</div>
      {!edits && <p style={{ margin: "6px 0" }}>{row.short}</p>}
      {concern && <p style={{ margin: "6px 0", fontWeight: 600, color: COLORS.rust }}>{concern}</p>}
      {suggestion && !edits && <Suggestion row={row} s={suggestion} onUse={() => setEdits(fixedParts(row, suggestion))} />}
      {edits ? (
        <div style={{ display: "grid", gap: 12, margin: "10px 0" }}>
          <label style={small}>Rating
            <select value={edits.verdict} onChange={(e) => setEdits({ ...edits, verdict: e.target.value })} style={{ ...field, minHeight: 44 }}>
              {Object.entries(EVIDENCE_LEVELS).map(([id, l]) => <option key={id} value={id}>{l.label}</option>)}
            </select>
          </label>
          {FIELDS.map((f) => (
            <label key={f.id} style={small}>{f.label}
              <textarea rows={f.rows} value={edits[f.id]} onChange={(e) => setEdits({ ...edits, [f.id]: e.target.value })} style={field} />
            </label>
          ))}
          <SourceEditor sources={edits.sources} onChange={(sources) => setEdits((e) => ({ ...e, sources }))} onWithdrawn={setWithdrawn} />
        </div>
      ) : (
        <details>
          <summary style={{ cursor: "pointer", minHeight: 44, lineHeight: "44px", fontWeight: 600, color: COLORS.primary }}>Read the whole claim</summary>
          <p style={{ marginTop: 0 }}>{row.explanation}</p>
          <p><strong>Limitations:</strong> {row.limitations}</p>
          <p><strong>What would change this:</strong> {row.would_change}</p>
          {row.caution && <p><strong>Safety warning:</strong> {row.caution}</p>}
        </details>
      )}
      {!edits && <details>
        <summary style={{ cursor: "pointer", minHeight: 44, lineHeight: "44px", fontWeight: 600, color: COLORS.primary }}>Sources ({row.sources?.length || 0})</summary>
        <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>
          {orderedSources(row.sources).map((s) => (
            <li key={s.url} style={{ marginBottom: 6 }}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span style={small}>{[s.study_type, s.publisher, s.year].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      </details>}
      <label style={{ ...small, display: "block", marginTop: 6 }}>
        {concern ? `Why is the rating right? (at least ${MIN_REASON} characters, or fix it first)` : "Note (optional)"}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} style={{ ...field, minHeight: 44 }} />
      </label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <button type="button" disabled={busy || !canApprove} onClick={approve} style={{ ...primaryButton, opacity: busy || !canApprove ? 0.5 : 1 }}>{edits ? "Save and approve" : "Approve"}</button>
        {edits
          ? <button type="button" disabled={busy} onClick={() => setEdits(null)} style={secondaryButton}>Cancel changes</button>
          : <button type="button" disabled={busy} onClick={() => setEdits({ verdict: row.verdict, ...Object.fromEntries(FIELDS.map((f) => [f.id, row[f.id] || ""])), sources: orderedSources(row.sources) })} style={secondaryButton}>Fix it</button>}
        <button type="button" disabled={busy} onClick={reject} style={{ ...secondaryButton, color: COLORS.rust }}>Reject</button>
      </div>
      {error && <p role="alert" style={{ margin: "10px 0 0", color: COLORS.rust }}>{error}</p>}
    </article>
  );
}

export default function PausedClaims({ onPublished }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [pile, setPile] = useState("mismatch");
  const [shown, setShown] = useState(PAGE);
  const [last, setLast] = useState(null);
  const refresh = useCallback(async () => {
    const { data, error: e } = await load();
    setError(e ? e.message : "");
    if (!e) setRows(data || []);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const done = (row, message, canUndo = false) => {
    setLast({ row, message, canUndo });
    setRows((list) => list.filter((r) => r.id !== row.id));
  };
  const undo = async () => {
    const { error: e } = await supabase.from("claims").update({ status: "paused" }).eq("id", last.row.id).eq("status", "retired");
    if (e) return setError(e.message);
    setLast(null);
    refresh();
  };

  if (error && !rows) return <p role="alert" style={{ fontFamily: SANS, color: COLORS.rust }}>{error}</p>;
  if (!rows) return <p role="status" style={{ fontFamily: SANS }}>Loading…</p>;
  const piles = sortPaused(rows);
  const list = piles[pile];
  return (
    <section style={{ fontFamily: SANS }}>
      <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
        {rows.length ? `${rows.length} ${rows.length === 1 ? "claim is" : "claims are"} hidden from the app until someone on the team reads ${rows.length === 1 ? "it" : "them"}. Approving one below puts it back, marked as checked by the team. The warnings only compare words, so check the sources too.` : "No claims are paused."}
      </p>
      {last && (
        <p role="status" style={{ ...card, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <span><strong>{last.row.claim}</strong>: {last.message}</span>
          {last.canUndo && <button type="button" onClick={undo} style={secondaryButton}>Undo</button>}
        </p>
      )}
      {error && <p role="alert" style={{ color: COLORS.rust }}>{error}</p>}
      <BulkApprove rows={rows} onChanged={async () => { await refresh(); onPublished(); }} />
      {rows.length > 0 && (
        <div role="group" aria-label="Which paused claims" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
          {PILES.map((p) => (
            <button key={p.id} type="button" aria-pressed={pile === p.id} onClick={() => { setPile(p.id); setShown(PAGE); }} style={pile === p.id ? primaryButton : secondaryButton}>
              {p.label} ({piles[p.id].length})
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && !list.length && <p style={{ fontSize: 14, color: COLORS.muted }}>None left here.</p>}
      {list.slice(0, shown).map((r) => <PausedCard key={r.id} row={r} onDone={done} onPublished={onPublished} />)}
      {list.length > shown && <button type="button" className="text-button" onClick={() => setShown(shown + PAGE)}>Show more ({list.length - shown} left)</button>}
    </section>
  );
}
