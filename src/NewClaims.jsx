// Review > New claims: claims Claude prepared that aren't in the app yet (src/lib/new-claims.js).
// Add them one at a time after reading, or add many general ones at once. Medicines, vaccines,
// supplements and treatments can only be added one at a time.
import React, { useCallback, useEffect, useState } from "react";
import { callApi } from "./lib/api.js";
import { supabase } from "./lib/supabase.js";
import { undoApproveMany } from "./lib/bulk-approve.js";
import { addOne, handledClaims, rejectOne, stillToAdd, unreject } from "./lib/new-claims-list.js";
import { CATEGORIES, categoriesOf } from "./lib/categories.js";
import { BulkPick, card, plural, rating } from "./BulkApprove.jsx";
import { PausedCard } from "./PausedClaims.jsx";
import { COLORS, SANS, primaryButton, secondaryButton } from "./ui.jsx";

const PAGE = 10;
const KEY = "medcheck.bulk.new"; // what "Add many" added here, so Undo works after a reload
const readDone = () => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};
const keepDone = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

export default function NewClaims({ onPublished }) {
  const [rows, setRows] = useState(null);
  const [topic, setTopic] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [skipped, setSkipped] = useState([]);
  const [last, setLast] = useState(null);
  const [added, setAdded] = useState(readDone);

  const refresh = useCallback(async () => {
    try { setRows(stillToAdd(await handledClaims(supabase))); } catch (e) { setError(e.message || String(e)); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const act = async (fn) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const remember = (ids) => { keepDone(ids); setAdded(ids); };
  const addMany = (ids) => act(async () => {
    const out = await callApi("team-tools", { action: "bulk-new", ids });
    remember([...new Set([...added, ...out.done])]);
    setSkipped(out.skipped.map((s) => ({ ...s, claim: rows.find((r) => r.id === s.id)?.claim || s.id })));
    setNote(`${plural(out.done.length)} added to the app.`);
    setOpen(false);
    await refresh();
    onPublished();
  });
  const undoMany = () => act(async () => {
    const back = await undoApproveMany(supabase, added);
    remember([]);
    setSkipped([]);
    setNote(`${plural(back.length)} taken out of the app again. You'll find ${back.length === 1 ? "it" : "them"} under Paused claims.`);
    onPublished();
  });
  const done = (row, message, canUndo = false) => {
    setLast({ row, message, canUndo });
    setRows((list) => list.filter((r) => r.id !== row.id));
  };
  const undoReject = () => act(async () => { await unreject(supabase, last.row); setLast(null); await refresh(); });

  if (!rows) return error ? <p role="alert" style={{ fontFamily: SANS, color: COLORS.rust }}>{error}</p> : <p role="status" style={{ fontFamily: SANS }}>Loading…</p>;
  const many = rows.filter((r) => !r.readFirst);
  const topics = CATEGORIES.map((c) => ({ ...c, count: rows.filter((r) => categoriesOf(r).includes(c.id)).length })).filter((c) => c.count);
  const list = topic === "all" ? rows : rows.filter((r) => categoriesOf(r).includes(topic));
  return (
    <section style={{ fontFamily: SANS }}>
      <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
        {rows.length ? `${rows.length} new ${rows.length === 1 ? "claim is" : "claims are"} ready to add. Claude wrote them from study summaries and trusted health pages, so read each one next to its sources. Claims you add one at a time show as checked by the team.` : "Every new claim has been added or rejected."}
      </p>
      {(many.length > 0 || added.length > 0 || note) && (
        <section style={card} aria-labelledby="add-many">
          <h2 id="add-many" style={{ fontSize: 18, lineHeight: 1.3, margin: "0 0 6px", color: COLORS.dark }}>Add many at once</h2>
          <p style={{ margin: "0 0 12px" }}>These will be labeled "Summarized by AI", not reviewed by the team. Claims about medicines, vaccines, supplements and treatments aren't included, because a person should read each of those first.</p>
          {many.length > 0 && <button type="button" disabled={busy} aria-expanded={open} onClick={() => { setOpen(!open); setNote(""); setSkipped([]); }} style={primaryButton}>Add all ({many.length})</button>}
          {open && many.length > 0 && (
            <BulkPick list={many} keep="Untick any you want to leave out." verb="Add" busy={busy} onRun={addMany} detail={(r) => <>{rating(r.verdict)}<span style={{ display: "block" }}>{r.short}</span></>} />
          )}
          {note && <p role="status" style={{ margin: "14px 0 0", fontWeight: 600, color: COLORS.dark }}>{note}</p>}
          {skipped.length > 0 && <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>{skipped.map((s) => <li key={s.id}><strong>{s.claim}</strong>: not added. {s.why}</li>)}</ul>}
          {!open && added.length > 0 && (
            <p style={{ margin: "12px 0 0", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <span>You added {plural(added.length)} together.</span>
              <button type="button" disabled={busy} aria-label={`Undo: take ${plural(added.length)} out of the app`} onClick={undoMany} style={secondaryButton}>{busy ? "Working…" : "Undo"}</button>
            </p>
          )}
        </section>
      )}
      {last && (
        <p role="status" style={{ ...card, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <span><strong>{last.row.claim}</strong>: {last.message}</span>
          {last.canUndo && <button type="button" disabled={busy} onClick={undoReject} style={secondaryButton}>Undo</button>}
        </p>
      )}
      {error && <p role="alert" style={{ color: COLORS.rust }}>{error}</p>}
      {rows.length > 0 && (
        <label style={{ display: "block", marginBottom: 14, fontSize: 14, color: COLORS.body }}>Topic
          <select value={topic} onChange={(e) => { setTopic(e.target.value); setShown(PAGE); }} style={{ display: "block", width: "100%", minHeight: 44, marginTop: 4, padding: 10, borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.white, color: COLORS.dark, fontFamily: SANS, fontSize: 16 }}>
            <option value="all">All topics ({rows.length})</option>
            {topics.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.count})</option>)}
          </select>
        </label>
      )}
      {list.slice(0, shown).map((r) => <PausedCard key={r.id} row={r} onDone={done} onPublished={onPublished} approveWith={addOne} rejectWith={rejectOne} tag={r.readFirst ? "AI draft about a medicine, vaccine, supplement or treatment. Read the sources before you approve it." : "AI draft. Nobody on the team has checked it yet."} />)}
      {list.length > shown && <button type="button" className="text-button" onClick={() => setShown(shown + PAGE)}>Show more ({list.length - shown} left)</button>}
    </section>
  );
}
