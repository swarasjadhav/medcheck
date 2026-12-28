// /add: anyone signed in can add a claim, the rating they'd give it, and links to credible sources.
// They also give their name, which is never published, so the team can give volunteer hours.
// It goes to the team's Review list (src/SubmittedClaims.jsx) and appears in MedCheck only after a
// team member writes the answer and approves it. No AI is used. The rules are in src/lib/add-claim.js.
import React, { useEffect, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Link2, Phone, Plus, Send, X } from "lucide-react";
import { provenance } from "../lib/provenance.js";
import { callApi } from "../lib/api.js";
import { checkAddClaim, checkLink, EMPTY_FORM, keepForm, MAX_CLAIM, MAX_NAME, MAX_NOTE, MAX_SCHOOL, MAX_SOURCES, RATINGS, readForm } from "../lib/add-claim.js";
import { EMERGENCY_MESSAGE, isEmergency } from "../lib/emergency.js";
import { myVolunteerRow } from "../lib/volunteer.js";
import { sameClaims } from "../lib/search.js";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import { NotifyButton } from "../WaitingClaims.jsx";
import { BackButton, ClaimRow, LevelIcon, ScreenTitle, bigActionButton, secondaryButton } from "../ui.jsx";

function Problem({ id, children }) {
  return children ? <p id={id} role="alert" className="add-problem"><CircleAlert size={16} aria-hidden="true" /> {children}</p> : null;
}

/** One link, with a note under it on who it's from as soon as it's pasted. */
function LinkField({ value, number, onChange, onRemove }) {
  const [left, setLeft] = useState(false);
  const check = value.trim() ? checkLink(value) : null;
  return (
    <div>
      <div className="add-link">
        <Link2 size={18} aria-hidden="true" />
        <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value} maxLength={600}
          aria-label={`Link ${number}`} aria-describedby={`link-note-${number}`} placeholder="Paste a link"
          onChange={(e) => onChange(e.target.value)} onBlur={() => setLeft(true)} />
        {onRemove && <button type="button" className="icon-button" onClick={onRemove} aria-label={`Remove link ${number}`}><X size={18} aria-hidden="true" /></button>}
      </div>
      <p id={`link-note-${number}`} role="status" className={check?.ok ? "add-good" : "add-problem"}>
        {check?.ok && <><CircleCheck size={16} aria-hidden="true" /> Trusted source: {check.name}</>}
        {check && !check.ok && left && <><CircleAlert size={16} aria-hidden="true" /> {check.message}</>}
      </p>
    </div>
  );
}

function Sent({ sent, onAgain, onBack }) {
  return (
    <div className="page">
      <section className="card empty-state appear" role="status">
        <span className="empty-icon"><CircleCheck size={28} strokeWidth={1.9} aria-hidden="true" /></span>
        <h1>Sent to our team</h1>
        <p>Our team will check your sources for "{sent.claim}". If they approve it, it will appear in MedCheck. They may change the wording or the rating.</p>
        <NotifyButton claimId={sent.claimId} claim={sent.claim} />
        <div className="add-actions">
          <button type="button" style={secondaryButton} onClick={onAgain}>Add another</button>
          <button type="button" style={secondaryButton} onClick={onBack}>Done</button>
        </div>
      </section>
    </div>
  );
}

export default function AddClaimScreen({ topics, user, onBack, onOpenTopic, onGoToAccount }) {
  const [form, setForm] = useState(readForm);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [sent, setSent] = useState(null);

  const set = (part, value) => {
    const next = { ...form, [part]: value };
    setForm(next);
    keepForm(next);
    setErrors((e) => ({ ...e, [part]: undefined }));
  };
  // Volunteers already gave their name and school, so those are filled in.
  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    myVolunteerRow(user.id).then((v) => {
      if (live && v) setForm((f) => ({ ...f, name: f.name || v.display_name, school: f.school || v.school }));
    }, () => {});
    return () => { live = false; };
  }, [user]);
  const setLink = (i, value) => set("links", form.links.map((l, n) => (n === i ? value : l)));
  const same = useMemo(() => (form.claim.trim().length > 8 ? sameClaims(topics, form.claim)[0] : null), [topics, form.claim]);
  const emergency = isEmergency(form.claim) || isEmergency(form.note);

  const send = async (event) => {
    event.preventDefault();
    setFailed("");
    const found = checkAddClaim(form).errors;
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!user) return onGoToAccount();
    setBusy(true);
    try {
      const out = await callApi("submit-claim", form);
      if (out.status === "in_review") {
        keepForm(null);
        setSent({ claim: form.claim.trim(), claimId: out.claim_id });
      } else setErrors(out.errors || {});
    } catch (e) {
      setFailed(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <Sent sent={sent} onBack={onBack} onAgain={() => { setForm({ ...EMPTY_FORM, name: form.name, school: form.school }); setErrors({}); setSent(null); }} />;
  return (
    <div className="page">
      <BackButton onClick={onBack} />
      <ScreenTitle title="Add a claim" subtitle="Heard something about health? Send it with your rating and sources. Our team checks every claim before it's published." />
      <form onSubmit={send} noValidate className="add-form">
        <section className="card">
          <label htmlFor="add-claim" className="add-title"><i aria-hidden="true">1</i> What's the claim?</label>
          <textarea id="add-claim" rows={2} value={form.claim} maxLength={MAX_CLAIM} onChange={(e) => set("claim", e.target.value)}
            aria-invalid={Boolean(errors.claim)} aria-describedby="add-claim-problem" placeholder="Sugar makes kids hyperactive" />
          <Problem id="add-claim-problem">{!emergency && errors.claim}</Problem>
          {emergency && (
            <div role="alert" className="add-emergency">
              <p>{EMERGENCY_MESSAGE}</p>
              <div className="add-actions">
                {["988", "911"].map((n) => <a key={n} href={`tel:${n}`} style={{ ...secondaryButton, textDecoration: "none" }}><Phone size={15} aria-hidden="true" /> Call {n}</a>)}
              </div>
            </div>
          )}
          {same && !emergency && (
            <div className="add-same">
              <p>{provenance(same).kind === "team" ? "We've already checked this one:" : "We already have this one. It's still under review:"}</p>
              <ClaimRow topic={same} onOpen={onOpenTopic} />
            </div>
          )}
        </section>

        <section className="card">
          <fieldset aria-describedby="add-rating-problem">
            <legend className="add-title"><i aria-hidden="true">2</i> How would you rate it?</legend>
            <div className="add-ratings">
              {RATINGS.map((id) => (
                <label key={id} className={`level-${id}`}>
                  <input type="radio" name="rating" value={id} checked={form.rating === id} onChange={() => set("rating", id)} />
                  <span className="add-rating-name"><LevelIcon level={id} size={18} /> {EVIDENCE_LEVELS[id].label}</span>
                  <span>{EVIDENCE_LEVELS[id].verdictNote}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Problem id="add-rating-problem">{errors.rating}</Problem>
        </section>

        <section className="card">
          <h2 className="add-title"><i aria-hidden="true">3</i> Where's the evidence?</h2>
          <p className="add-hint">Link to a study on PubMed, or a page from a trusted site like the CDC, NIH, WHO, NHS or Mayo Clinic.</p>
          {form.links.map((link, i) => (
            <LinkField key={i} number={i + 1} value={link} onChange={(v) => setLink(i, v)}
              onRemove={form.links.length > 1 ? () => set("links", form.links.filter((_, n) => n !== i)) : null} />
          ))}
          {form.links.length < MAX_SOURCES && (
            <button type="button" className="text-button" onClick={() => set("links", [...form.links, ""])}><Plus size={16} aria-hidden="true" /> Add another link</button>
          )}
          <Problem>{errors.links}</Problem>
          <label htmlFor="add-note" className="add-label">What do your sources say? <span>(optional)</span></label>
          <textarea id="add-note" rows={3} value={form.note} maxLength={MAX_NOTE} onChange={(e) => set("note", e.target.value)} aria-invalid={Boolean(errors.note)} aria-describedby="add-note-problem" />
          <Problem id="add-note-problem">{!emergency && errors.note}</Problem>
        </section>

        <section className="card">
          <h2 className="add-title"><i aria-hidden="true">4</i> Who's sending it?</h2>
          <p className="add-hint">It's never shown in the app. Our team uses it to give volunteer hours, and may share your name and hours with your school club if you volunteer for one.</p>
          <label htmlFor="add-name" className="add-label">Your first and last name</label>
          <input id="add-name" className="add-input" autoComplete="name" value={form.name} maxLength={MAX_NAME} onChange={(e) => set("name", e.target.value)} aria-invalid={Boolean(errors.name)} aria-describedby="add-name-problem" />
          <Problem id="add-name-problem">{errors.name}</Problem>
          <label htmlFor="add-school" className="add-label">School or club <span>(optional)</span></label>
          <input id="add-school" className="add-input" value={form.school} maxLength={MAX_SCHOOL} onChange={(e) => set("school", e.target.value)} placeholder="Reagan HOSA" aria-invalid={Boolean(errors.school)} aria-describedby="add-school-problem" />
          <Problem id="add-school-problem">{errors.school}</Problem>
        </section>

        {failed && <Problem>{failed}</Problem>}
        <button type="submit" style={{ ...bigActionButton, opacity: busy || emergency ? 0.6 : 1 }} disabled={busy || emergency}>
          {busy ? "Checking your sources…" : user ? <><Send size={18} aria-hidden="true" /> Send to the team</> : "Sign in to send"}
        </button>
        <p className="add-hint" style={{ textAlign: "center", margin: "12px 0 0" }}>
          {user ? "Please don't put anything personal in the claim or your notes." : "We'll keep what you've written while you sign in."}
        </p>
      </form>
    </div>
  );
}
