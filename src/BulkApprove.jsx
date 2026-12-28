// Review > Paused claims, at the top: put many claims back at once. The list and the number show first,
// any claim can be unticked, there's one confirmation, and Undo takes them out again.
// These claims keep the "Summarized by AI" label, because nobody read them one by one.
import React, { useState } from "react";
import { callApi } from "./lib/api.js";
import { supabase } from "./lib/supabase.js";
import { approveMany, bulkLists, suggestionFor, undoApproveMany } from "./lib/bulk-approve.js";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { COLORS, LEVEL_COLORS, SANS, primaryButton, secondaryButton } from "./ui.jsx";

export const card = { background: COLORS.white, boxShadow: "var(--shadow)", borderRadius: 16, padding: 16, marginBottom: 16, fontFamily: SANS, fontSize: 14, lineHeight: 1.55, color: COLORS.body };
export const plural = (n) => `${n} ${n === 1 ? "claim" : "claims"}`;
export const rating = (v) => <span style={{ fontWeight: 600, color: LEVEL_COLORS[v]?.text }}>{EVIDENCE_LEVELS[v]?.label}</span>;

// What each button did is kept on this device, so Undo still works after a reload.
const KEY = "medcheck.bulk.done";
const KINDS = ["approve", "fix"];
const readDone = () => {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* nothing kept */ }
  return Object.fromEntries(KINDS.map((k) => [k, Array.isArray(v?.[k]) ? v[k] : []]));
};
const keepDone = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

/** The ticked list for one bulk button, then one confirmation. Everything starts ticked. */
export function BulkPick({ list, detail, keep, verb, busy, onRun }) {
  const [off, setOff] = useState([]); // unticked ids
  const [sure, setSure] = useState(false);
  const ids = list.map((r) => r.id).filter((id) => !off.includes(id));
  return (
    <div style={{ marginTop: 14 }}>
      <p style={{ margin: "0 0 8px", fontWeight: 600, color: COLORS.dark }}>{ids.length} of {list.length} ticked. {keep}</p>
      <ul style={{ listStyle: "none", margin: "0 0 14px", padding: 0, maxHeight: 420, overflowY: "auto", border: `1px solid ${COLORS.border}`, borderRadius: 12 }}>
        {list.map((r) => (
          <li key={r.id} style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            <label style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 12px", cursor: "pointer" }}>
              <input type="checkbox" disabled={busy} checked={!off.includes(r.id)} onChange={(e) => { setSure(false); setOff(e.target.checked ? off.filter((x) => x !== r.id) : [...off, r.id]); }} style={{ width: 20, height: 20, marginTop: 1, flex: "none" }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 600, color: COLORS.dark }}>{r.claim}</span>
                {detail(r)}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {sure ? (
        <div role="group" aria-label="Confirm">
          <p style={{ margin: "0 0 10px", fontWeight: 600, color: COLORS.dark }}>Put {plural(ids.length)} in the app now? Everyone will be able to see {ids.length === 1 ? "it" : "them"} right away.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" autoFocus disabled={busy} onClick={() => onRun(ids)} style={{ ...primaryButton, opacity: busy ? 0.5 : 1 }}>{busy ? "Working…" : `Yes, put ${plural(ids.length)} in`}</button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} style={secondaryButton}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={busy || !ids.length} onClick={() => setSure(true)} style={{ ...primaryButton, opacity: ids.length ? 1 : 0.5 }}>{verb} {plural(ids.length)}</button>
      )}
    </div>
  );
}

export default function BulkApprove({ rows, onChanged }) {
  const [kind, setKind] = useState(null); // "approve" | "fix"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [skipped, setSkipped] = useState([]);
  const [done, setDone] = useState(readDone);
  const [note, setNote] = useState("");
  const lists = bulkLists(rows);
  const list = kind ? lists[kind] : [];
  if (!lists.approve.length && !lists.fix.length && !KINDS.some((k) => done[k].length) && !note) return null;

  const open = (k) => { setKind(kind === k ? null : k); setError(""); setNote(""); setSkipped([]); };
  const act = async (fn) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const names = (list) => list.map((s) => ({ ...s, claim: rows.find((r) => r.id === s.id)?.claim || s.id }));
  const remember = (k, list) => { const next = { ...done, [k]: list }; keepDone(next); setDone(next); };
  const run = (ids) => act(async () => {
    const out = kind === "fix" ? await callApi("team-tools", { action: "bulk-fix", ids }) : { done: await approveMany(supabase, ids), skipped: [] };
    const missed = kind === "approve" ? ids.filter((id) => !out.done.includes(id)).map((id) => ({ id, why: "It isn't paused any more." })) : out.skipped;
    remember(kind, [...new Set([...done[kind], ...out.done])]);
    setSkipped(names(missed));
    setNote(`${plural(out.done.length)} put in the app.`);
    setKind(null);
    await onChanged();
  });
  const undo = (k) => act(async () => {
    const back = k === "fix" ? (await callApi("team-tools", { action: "bulk-undo", ids: done.fix })).done : await undoApproveMany(supabase, done.approve);
    const left = done[k].length - back.length;
    remember(k, []);
    setSkipped([]);
    setNote(`${plural(back.length)} taken out of the app again.${left ? ` ${plural(left)} had changed since, so ${left === 1 ? "it was" : "they were"} left alone.` : ""}`);
    await onChanged();
  });

  return (
    <section style={card} aria-labelledby="bulk-title">
      <h2 id="bulk-title" style={{ fontSize: 18, lineHeight: 1.3, margin: "0 0 6px", color: COLORS.dark }}>Approve many at once</h2>
      <p style={{ margin: "0 0 12px" }}>Claude read the study summaries for these claims and suggests putting them back. They'll be labeled "Summarized by AI", not reviewed by the team. Judgment calls and claims to reject stay paused.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {lists.approve.length > 0 && <button type="button" disabled={busy} aria-expanded={kind === "approve"} onClick={() => open("approve")} style={kind === "fix" ? secondaryButton : primaryButton}>Approve all ({lists.approve.length})</button>}
        {lists.fix.length > 0 && <button type="button" disabled={busy} aria-expanded={kind === "fix"} onClick={() => open("fix")} style={kind === "fix" ? primaryButton : secondaryButton}>Fix and approve all ({lists.fix.length})</button>}
      </div>
      {kind && list.length > 0 && (
        <BulkPick
          key={kind}
          list={list}
          keep="Untick any you want to leave paused."
          verb={kind === "fix" ? "Fix and approve" : "Approve"}
          busy={busy}
          onRun={run}
          detail={(r) => {
            const s = suggestionFor(r);
            const to = s?.edits?.verdict;
            return (
              <>
                {rating(r.verdict)}{to && to !== r.verdict && <> changes to {rating(to)}</>}
                <span style={{ display: "block" }}>{s?.edits?.short || r.short}</span>
                {kind === "fix" && <span style={{ display: "block", fontSize: 13, color: COLORS.muted }}>Why: {s?.why}</span>}
              </>
            );
          }}
        />
      )}
      {note && <p role="status" style={{ margin: "14px 0 0", fontWeight: 600, color: COLORS.dark }}>{note}</p>}
      {skipped.length > 0 && <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>{skipped.map((s) => <li key={s.id}><strong>{s.claim}</strong>: not changed. {s.why}</li>)}</ul>}
      {!kind && KINDS.filter((k) => done[k].length).map((k) => (
        <p key={k} style={{ margin: "12px 0 0", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <span>You {k === "fix" ? "fixed and approved" : "approved"} {plural(done[k].length)} together.</span>
          <button type="button" disabled={busy} aria-label={`Undo: take ${plural(done[k].length)} out of the app`} onClick={() => undo(k)} style={secondaryButton}>{busy ? "Working…" : "Undo"}</button>
        </p>
      ))}
      {error && <p role="alert" style={{ margin: "12px 0 0", color: COLORS.rust }}>{error}</p>}
    </section>
  );
}
