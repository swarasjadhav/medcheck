// Add and remove a claim's sources, for the team's Review screen. Studies are looked up on PubMed, so
// their title, journal and year are the real ones, and withdrawn studies are pointed out.
// `sources` is the list, `onChange` gets the new one, and `onWithdrawn` gets the PubMed numbers of withdrawn studies.
import React, { useEffect, useId, useState } from "react";
import { callApi } from "./lib/api.js";
import { addSource, readSourceInput, sourceFromPubMed } from "./lib/source-edit.js";
import { COLORS, SANS, secondaryButton } from "./ui.jsx";

const small = { fontSize: 12.5, color: COLORS.muted };
const input = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, marginTop: 4, padding: 10, borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.white, color: COLORS.dark, fontFamily: SANS, fontSize: 16 };
const PER_LOOKUP = 8; // the most the server looks up at once

const lookUp = async (pmids) => (await callApi("check-sources", { pmids })).results || [];

export default function SourceEditor({ sources, onChange, onWithdrawn }) {
  const id = useId();
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [page, setPage] = useState(null); // a website link waiting for its title
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [withdrawn, setWithdrawn] = useState([]);
  const [unchecked, setUnchecked] = useState(false);

  // Once, when the editor opens: were any of the studies already on the claim withdrawn?
  useEffect(() => {
    let live = true;
    const pmids = sources.map((s) => s.pmid).filter(Boolean);
    const groups = [];
    for (let i = 0; i < pmids.length; i += PER_LOOKUP) groups.push(pmids.slice(i, i + PER_LOOKUP));
    Promise.all(groups.map(lookUp)).then((found) => {
      if (!live) return;
      const bad = found.flat().filter((r) => r.retracted).map((r) => r.pmid);
      setWithdrawn(bad);
      onWithdrawn?.(bad);
    }, () => live && setUnchecked(true));
    return () => { live = false; };
  }, []);

  const add = (source) => {
    const out = addSource(sources, source);
    if ("error" in out) return setError(out.error);
    onChange(out.sources);
    setText("");
    setTitle("");
    setPage(null);
  };
  const submit = async () => {
    setError("");
    if (page) {
      if (title.trim().length < 3) return setError("Type the page's title.");
      return add({ title: title.trim(), publisher: page.publisher, year: null, url: page.url, pmid: null, study_type: null });
    }
    const read = readSourceInput(text);
    if ("error" in read) return setError(read.error);
    if ("url" in read) return setPage(read);
    setBusy(true);
    try {
      const [r] = await lookUp([read.pmid]);
      if (!r?.found) setError(`PubMed has no study with the number ${read.pmid}.`);
      else if (r.retracted) setError(`"${r.title}" was withdrawn, so it can't be used as a source.`);
      else add(sourceFromPubMed(r));
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  const onEnter = (e) => { if (e.key === "Enter") { e.preventDefault(); if (!busy) submit(); } };

  return (
    <fieldset style={{ border: "none", margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ ...small, padding: 0 }}>Sources ({sources.length})</legend>
      <ul style={{ listStyle: "none", margin: "4px 0 10px", padding: 0 }}>
        {sources.map((s) => (
          <li key={s.url} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: `1px solid ${COLORS.border}` }}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span style={small}>{[s.study_type, s.publisher, s.year].filter(Boolean).join(" · ")}</span>
              {withdrawn.includes(s.pmid) && <strong style={{ display: "block", color: COLORS.rust }}>This study was withdrawn. Remove it.</strong>}
            </span>
            <button type="button" aria-label={`Remove ${s.title}`} onClick={() => { setError(""); onChange(sources.filter((x) => x !== s)); }} style={{ flex: "none", minHeight: 44, padding: "0 6px", border: "none", background: "none", cursor: "pointer", fontFamily: SANS, fontSize: 14, fontWeight: 600, color: COLORS.rust }}>Remove</button>
          </li>
        ))}
      </ul>
      {unchecked && <p style={{ ...small, margin: "0 0 10px" }}>We couldn't check PubMed for withdrawn studies just now.</p>}
      <label htmlFor={`${id}-link`} style={small}>Add a source: a PubMed link or number, or a page on a trusted health site</label>
      <input id={`${id}-link`} value={text} maxLength={500} onChange={(e) => { setText(e.target.value); setPage(null); setError(""); }} onKeyDown={onEnter} style={input} />
      {page && (
        <label style={{ ...small, display: "block", marginTop: 8 }}>The page's title ({page.publisher})
          <input autoFocus value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} onKeyDown={onEnter} style={input} />
        </label>
      )}
      <button type="button" disabled={busy || !text.trim()} onClick={submit} style={{ ...secondaryButton, marginTop: 8, opacity: busy || !text.trim() ? 0.5 : 1 }}>{busy ? "Looking it up…" : "Add source"}</button>
      {error && <p role="alert" style={{ margin: "8px 0 0", color: COLORS.rust }}>{error}</p>}
    </fieldset>
  );
}
