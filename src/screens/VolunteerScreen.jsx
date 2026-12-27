// /volunteer: volunteers (for example HOSA students) research a claim and submit it for review.
// A submission goes to the team's review queue. It is never published until the team approves it,
// and volunteers can't approve their own. Each approved claim counts as 30 minutes.
import React, { useCallback, useEffect, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { supabase } from "../lib/supabase.js";
import { EVIDENCE_LEVELS, LEVEL_DEFINITIONS, LEVEL_ORDER } from "../evidence-levels.js";
import {
  MINUTES_PER_APPROVED_CLAIM, buildSubmission, checkPmids, joinVolunteers, mySubmissions, myVolunteerRow, submitClaim,
} from "../lib/volunteer.js";
import { COLORS, LEVEL_COLORS, SANS, SERIF, ScreenTitle, SectionLabel, primaryButton, secondaryButton } from "../ui.jsx";

const card = { background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 16, marginBottom: 16, fontFamily: SANS, fontSize: 14, color: COLORS.dark, lineHeight: 1.55 };
const inputStyle = { width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: 10, border: `1px solid ${COLORS.border}`, fontFamily: SANS, fontSize: 16, color: COLORS.dark, background: COLORS.white, marginBottom: 4 };
const labelStyle = { display: "block", fontFamily: SANS, fontSize: 13, fontWeight: 600, color: COLORS.dark, margin: "10px 0 5px" };
const hint = { fontSize: 12.5, color: COLORS.muted, margin: "0 0 4px" };
const errorText = { color: COLORS.rust, fontSize: 13, margin: "2px 0 6px" };

function Field({ id, label, help, error, multiline, ...rest }) {
  const Tag = multiline ? "textarea" : "input";
  return (
    <div>
      <label htmlFor={id} style={labelStyle}>{label}</label>
      {help && <p id={`${id}-help`} style={hint}>{help}</p>}
      <Tag id={id} aria-describedby={help ? `${id}-help` : undefined} aria-invalid={Boolean(error)} style={{ ...inputStyle, ...(multiline ? { minHeight: 90, resize: "vertical" } : {}) }} {...rest} />
      {error && <p role="alert" style={errorText}>{error}</p>}
    </div>
  );
}

function JoinForm({ onJoined }) {
  const [name, setName] = useState("");
  const [school, setSchool] = useState("");
  const [state, setState] = useState({ step: "idle" });
  const send = async (e) => {
    e.preventDefault();
    setState({ step: "sending" });
    try {
      await joinVolunteers({ displayName: name, school });
      onJoined();
    } catch (err) {
      setState({ step: "error", error: err.message });
    }
  };
  return (
    <form style={card} onSubmit={send}>
      <h2 style={{ fontFamily: SERIF, fontSize: 18, margin: "0 0 6px" }}>Volunteer with MedCheck</h2>
      <p style={{ margin: "0 0 6px" }}>
        Research a health claim, rate the evidence and list your sources. The MedCheck team reviews every
        claim before it's published. Each claim the team approves counts as {MINUTES_PER_APPROVED_CLAIM} minutes of volunteer time.
      </p>
      <p style={hint}>
        The MedCheck team sees your name, school and account email so they can approve you and log your hours.
      </p>
      <Field id="vol-name" label="Your name (as it should appear on your hours log)" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="name" />
      <Field id="vol-school" label="Your school" value={school} onChange={(e) => setSchool(e.target.value)} maxLength={120} required autoComplete="organization" />
      <button type="submit" style={{ ...primaryButton, marginTop: 10 }} disabled={state.step === "sending"}>
        {state.step === "sending" ? "Sending…" : "Ask to join"}
      </button>
      {state.step === "error" && <p role="alert" style={errorText}>{state.error}</p>}
    </form>
  );
}

const emptyForm = { claim: "", short: "", explanation: "", limitations: "", wouldChange: "", verdict: "", sources: [] };

function Sources({ sources, onChange }) {
  const [pmidText, setPmidText] = useState("");
  const [link, setLink] = useState({ url: "", title: "", publisher: "", year: "" });
  const [state, setState] = useState({ step: "idle" });

  const addPmids = async () => {
    const pmids = pmidText.split(/[\s,]+/).map((p) => p.trim()).filter(Boolean);
    if (!pmids.length) return;
    setState({ step: "checking" });
    try {
      const out = await checkPmids(pmids);
      const found = out.results.filter((r) => r.found).map((r) => ({ ...r, checked: true }));
      const missing = out.results.filter((r) => !r.found).map((r) => r.pmid);
      const have = new Set(sources.map((s) => s.pmid).filter(Boolean));
      onChange([...sources, ...found.filter((r) => !have.has(r.pmid))]);
      setPmidText("");
      setState(missing.length ? { step: "error", error: `PubMed has no study with ID ${missing.join(", ")}.` } : { step: "idle" });
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };
  const addLink = () => {
    onChange([...sources, { ...link }]);
    setLink({ url: "", title: "", publisher: "", year: "" });
  };

  return (
    <fieldset style={{ border: "none", padding: 0, margin: "10px 0 0" }}>
      <legend style={labelStyle}>Sources</legend>
      <p style={hint}>
        Use PubMed when you can: paste the number at the end of a PubMed link, for example 12345678, and press Check.
        For anything else, add a link to a trusted source such as a health agency or a journal.
      </p>
      {sources.length > 0 && (
        <ol style={{ paddingLeft: 20, margin: "6px 0" }}>
          {sources.map((s, i) => (
            <li key={s.pmid || s.url || i} style={{ marginBottom: 4 }}>
              {s.pmid ? <Check size={13} color={COLORS.teal} aria-label="Checked on PubMed" /> : null}{" "}
              {s.title || s.url} <span style={hint}>{[s.journal || s.publisher, s.year].filter(Boolean).join(", ")}</span>{" "}
              <button type="button" onClick={() => onChange(sources.filter((_, j) => j !== i))} style={{ border: "none", background: "none", cursor: "pointer", color: COLORS.rust }}>
                <X size={13} aria-hidden="true" /><span className="sr-only">Remove source {i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <div style={{ flex: 1 }}>
          <Field id="vol-pmids" label="PubMed IDs" value={pmidText} onChange={(e) => setPmidText(e.target.value)} inputMode="numeric" placeholder="12345678, 23456789" />
        </div>
        <button type="button" style={{ ...secondaryButton, marginBottom: 4 }} onClick={addPmids} disabled={state.step === "checking"}>
          {state.step === "checking" ? "Checking…" : "Check"}
        </button>
      </div>
      {state.step === "error" && <p role="alert" style={errorText}>{state.error}</p>}
      <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: "pointer", color: COLORS.teal, fontWeight: 600 }}>Add a link instead</summary>
        <Field id="vol-link-url" label="Link (starts with https://)" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} type="url" />
        <Field id="vol-link-title" label="Title" value={link.title} onChange={(e) => setLink({ ...link, title: e.target.value })} />
        <Field id="vol-link-publisher" label="Who published it (optional)" value={link.publisher} onChange={(e) => setLink({ ...link, publisher: e.target.value })} />
        <Field id="vol-link-year" label="Year (optional)" value={link.year} onChange={(e) => setLink({ ...link, year: e.target.value })} inputMode="numeric" maxLength={4} />
        <button type="button" style={{ ...secondaryButton, marginTop: 6 }} onClick={addLink}>
          <Plus size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> Add this link
        </button>
      </details>
    </fieldset>
  );
}

function SubmitForm({ onSubmitted }) {
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [state, setState] = useState({ step: "idle" });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const built = buildSubmission(form);
    setErrors(built.errors);
    if (!built.content) return setState({ step: "error", error: "Please fix the parts marked above." });
    setState({ step: "sending" });
    try {
      await submitClaim(built.content);
      setForm(emptyForm);
      setState({ step: "sent" });
      onSubmitted();
    } catch (err) {
      setState({ step: "error", error: err.message });
    }
  };

  return (
    <form style={card} onSubmit={submit} noValidate>
      <h2 style={{ fontFamily: SERIF, fontSize: 18, margin: "0 0 6px" }}>Submit a claim</h2>
      <p style={hint}>The team reviews it before anyone else can see it. You can't change it after you submit.</p>
      <Field id="vol-claim" label="The claim, as people say it" value={form.claim} onChange={set("claim")} maxLength={200} error={errors.claim} placeholder="Cracking your knuckles causes arthritis" />
      <fieldset style={{ border: "none", padding: 0, margin: "10px 0 0" }}>
        <legend style={labelStyle}>Rating</legend>
        {LEVEL_ORDER.map((level) => (
          <label key={level} style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0", cursor: "pointer" }}>
            <input type="radio" name="vol-verdict" value={level} checked={form.verdict === level} onChange={set("verdict")} style={{ marginTop: 4 }} />
            <span>
              <strong style={{ color: LEVEL_COLORS[level].text }}>{EVIDENCE_LEVELS[level].label}</strong>
              <span style={{ display: "block", ...hint }}>{LEVEL_DEFINITIONS[level]}</span>
            </span>
          </label>
        ))}
        {errors.verdict && <p role="alert" style={errorText}>{errors.verdict}</p>}
      </fieldset>
      <Field id="vol-short" label="One-line answer" help="Shown in the feed, for example: No, studies don't find a link." value={form.short} onChange={set("short")} maxLength={160} error={errors.short} />
      <Field id="vol-explanation" label="Summary of the evidence" help="What did the studies find? Use your own words; don't copy the abstract." value={form.explanation} onChange={set("explanation")} maxLength={2000} error={errors.explanation} multiline />
      <Field id="vol-limitations" label="Limits of the evidence" help="For example: small studies, only in adults, only in animals." value={form.limitations} onChange={set("limitations")} maxLength={1000} error={errors.limitations} multiline />
      <Field id="vol-would-change" label="What would change the rating" value={form.wouldChange} onChange={set("wouldChange")} maxLength={500} error={errors.wouldChange} multiline />
      <Sources sources={form.sources} onChange={(sources) => setForm({ ...form, sources })} />
      {errors.sources && <p role="alert" style={errorText}>{errors.sources}</p>}
      <button type="submit" style={{ ...primaryButton, marginTop: 14 }} disabled={state.step === "sending"}>
        {state.step === "sending" ? "Submitting…" : "Submit for review"}
      </button>
      {state.step === "sent" && <p role="status" style={{ color: COLORS.teal, margin: "8px 0 0" }}>Submitted. The team will review it.</p>}
      {state.step === "error" && <p role="alert" style={errorText}>{state.error}</p>}
    </form>
  );
}

const STATUS_TEXT = { in_review: "Waiting for review", published: "Approved and published", rejected: "Not approved", editing: "Being edited" };

function MySubmissions({ rows }) {
  if (!rows) return null;
  const approved = rows.filter((r) => r.status === "published").length;
  return (
    <section>
      <SectionLabel>Your submissions</SectionLabel>
      <p style={{ fontFamily: SANS, fontSize: 14, margin: "0 0 10px" }}>
        {rows.length} submitted, {approved} approved: {(approved * MINUTES_PER_APPROVED_CLAIM) / 60} hours so far.
      </p>
      {rows.map((r) => (
        <article key={r.id} style={card}>
          <div style={hint}>{new Date(r.created_at).toLocaleDateString()} · {STATUS_TEXT[r.status] || r.status}</div>
          <h3 style={{ fontFamily: SERIF, fontSize: 16, margin: "4px 0" }}>"{r.content?.claim}"</h3>
          {(r.draft_reviews || []).filter((v) => v.note).map((v, i) => (
            <p key={i} style={{ margin: "4px 0" }}><strong>Team note:</strong> {v.note}</p>
          ))}
        </article>
      ))}
    </section>
  );
}

export default function VolunteerScreen({ user, onGoToAccount }) {
  const [vol, setVol] = useState(undefined);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    try {
      const v = await myVolunteerRow(user.id);
      setVol(v);
      if (v?.status === "active") setRows(await mySubmissions(user.id));
    } catch (e) {
      setError(e.message);
    }
  }, [user]);
  useEffect(() => { load(); }, [load]);

  let body;
  if (!supabase) body = <p style={card}>Volunteering isn't set up yet.</p>;
  else if (!user) {
    body = (
      <div style={card}>
        <p style={{ margin: "0 0 10px" }}>Sign in or make an account to volunteer.</p>
        <button style={primaryButton} onClick={onGoToAccount}>Sign in</button>
      </div>
    );
  } else if (error) body = <p role="alert" style={errorText}>{error}</p>;
  else if (vol === undefined) body = <p role="status" style={card}>Loading…</p>;
  else if (vol === null) body = <JoinForm onJoined={load} />;
  else if (vol.status === "pending") body = <p role="status" style={card}>Thanks, {vol.display_name}. The MedCheck team will approve your request, and then you can submit claims here.</p>;
  else if (vol.status === "removed") body = <p style={card}>Your volunteer access is off. Contact the MedCheck team if you think that's a mistake.</p>;
  else body = (<><SubmitForm onSubmitted={load} /><MySubmissions rows={rows} /></>);

  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg, padding: "18px 18px 28px" }}>
      <ScreenTitle title="Volunteer" subtitle="Research claims for MedCheck. The team reviews every one." />
      {body}
    </div>
  );
}
