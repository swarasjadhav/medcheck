// "Add a claim you saw online": the person gives the claim, a short summary of what the page says,
// the link (from a trusted health site) and the rating they think fits. The AI checks the summary
// against the page and researches the claim on PubMed and the trusted sites. All rules are on the
// server (api/_lib/submission.ts). No AI rating is shown here: the draft goes to the team, and the
// claim appears only after a team member approves it.
import React, { useState } from "react";
import { callApi } from "./lib/api.js";
import { ConsentBox, agreeToAi } from "./AiAnswer.jsx";
import { NotifyButton } from "./WaitingClaims.jsx";
import { COLORS, SANS, SERIF, primaryButton, secondaryButton } from "./ui.jsx";

const RATINGS = [
  { id: "strong", label: "True" },
  { id: "limited", label: "Possibly true" },
  { id: "unclear", label: "Unclear" },
  { id: "contradicts", label: "False" },
];

const field = { width: "100%", boxSizing: "border-box", minHeight: 44, border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: "10px 12px", fontFamily: SANS, fontSize: 16, color: COLORS.dark, background: COLORS.white, marginTop: 4 };
const labelStyle = { display: "block", fontFamily: SANS, fontSize: 14, fontWeight: 600, color: COLORS.dark, marginBottom: 12 };

export default function SubmitClaim({ user, onGoToAccount, onOpenTopic, onClaimsAdded, aiOn = true }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ claim: "", summary: "", url: "", rating: "" });
  const [state, setState] = useState({ step: "form" });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const send = async () => {
    setState({ step: "checking" });
    try {
      const out = await callApi("submit-claim", form);
      setState({ step: "done", out });
      if (out.status === "added") onClaimsAdded?.();
    } catch (e) {
      if (e.message === "consent_needed") setState({ step: "consent" });
      else setState({ step: "error", error: e.message });
    }
  };

  if (!aiOn) {
    return (
      <p style={{ marginTop: 16, fontFamily: SANS, fontSize: 13, color: COLORS.muted }}>
        Soon you'll be able to add a health claim you saw online, and the AI will check it against trusted sources. It isn't turned on in this version of the app yet.
      </p>
    );
  }
  if (!open) {
    return (
      <button style={{ ...secondaryButton, width: "100%", minHeight: 44, marginTop: 16 }} onClick={() => setOpen(true)}>
        Saw a health claim online? Add it
      </button>
    );
  }
  return (
    <section aria-labelledby="submit-title" style={{ marginTop: 16, background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 14, padding: 16, fontFamily: SANS, color: COLORS.dark }}>
      <h2 id="submit-title" style={{ fontFamily: SERIF, fontSize: 18, margin: "0 0 6px" }}>Add a claim you saw online</h2>
      <p style={{ margin: "0 0 12px", fontSize: 14, color: COLORS.muted }}>
        Give us the claim, what a trusted health site says about it, and the link. MedCheck checks your summary against that page
        and pulls the matching PubMed studies, and the AI summarizes them and rates the claim. If it passes every check, it's added to
        MedCheck right away, labeled "Summarized by AI", and our team still looks it over.
      </p>
      {!user ? (
        <>
          <p style={{ margin: "0 0 10px" }}>Please sign in to add a claim.</p>
          <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
        </>
      ) : state.step === "consent" ? (
        <ConsentBox onAgree={async () => { try { await agreeToAi(); await send(); } catch (e) { setState({ step: "error", error: e.message }); } }} onCancel={() => setState({ step: "form" })} />
      ) : state.step === "done" ? (
        <Result out={state.out} claim={form.claim} onOpenTopic={onOpenTopic} onAgain={() => { setForm({ claim: "", summary: "", url: "", rating: "" }); setState({ step: "form" }); }} onEdit={() => setState({ step: "form" })} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label style={labelStyle}>The claim
            <input style={field} value={form.claim} onChange={set("claim")} maxLength={200} required placeholder="Drinking cold water after meals causes cancer" />
          </label>
          <label style={labelStyle}>What the trusted site says (your summary)
            <textarea style={{ ...field, minHeight: 110 }} value={form.summary} onChange={set("summary")} minLength={40} maxLength={1200} required />
          </label>
          <label style={labelStyle}>Link to the page
            <input style={field} type="url" inputMode="url" value={form.url} onChange={set("url")} required placeholder="https://www.cdc.gov/..." />
            <span style={{ display: "block", fontWeight: 400, fontSize: 12.5, color: COLORS.muted, marginTop: 4 }}>
              From CDC, NIH, MedlinePlus, WHO, FDA, Mayo Clinic, Cleveland Clinic, NHS or Cochrane.
            </span>
          </label>
          <fieldset style={{ border: "none", padding: 0, margin: "0 0 12px" }}>
            <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>Is the claim true?</legend>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {RATINGS.map((r) => (
                <label key={r.id} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 12px", border: `1px solid ${form.rating === r.id ? COLORS.teal : COLORS.border}`, borderRadius: 999, cursor: "pointer" }}>
                  <input type="radio" name="rating" value={r.id} checked={form.rating === r.id} onChange={set("rating")} required /> {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          {state.step === "error" && <p role="alert" style={{ color: COLORS.rust }}>{state.error}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" style={primaryButton} disabled={state.step === "checking"}>
              {state.step === "checking" ? "The AI is checking… this can take a minute or two" : "Check and add"}
            </button>
            <button type="button" style={secondaryButton} onClick={() => setOpen(false)}>Close</button>
          </div>
          <p style={{ fontSize: 12.5, color: COLORS.muted, margin: "10px 0 0" }}>Counts as one of your AI checks for today.</p>
        </form>
      )}
    </section>
  );
}

function Result({ out, claim, onOpenTopic, onAgain, onEdit }) {
  if (out.status === "added") {
    return (
      <div role="status">
        <p style={{ fontWeight: 700, margin: "0 0 8px", color: COLORS.teal }}>Added to MedCheck</p>
        <p style={{ margin: "0 0 10px" }}>{out.message}</p>
        <div style={{ marginTop: 10 }}><button style={secondaryButton} onClick={onAgain}>Add another</button></div>
      </div>
    );
  }
  if (out.status === "in_review") {
    return (
      <div role="status">
        <p style={{ fontWeight: 600, margin: "0 0 8px" }}>Sent to our team</p>
        <p style={{ margin: "0 0 10px" }}>{out.message}</p>
        <NotifyButton claimId={out.claim_id} claim={claim} />
        <div style={{ marginTop: 10 }}><button style={secondaryButton} onClick={onAgain}>Add another</button></div>
      </div>
    );
  }
  const title = out.status === "team_only" ? "Sent to our team" : out.status === "not_accepted" ? "Please fix this first" : "Not added yet. Here's what didn't match";
  return (
    <div role="status">
      <p style={{ fontWeight: 600, margin: "0 0 6px" }}>{title}</p>
      <ul style={{ paddingLeft: 20, margin: "0 0 10px" }}>{(out.problems || []).map((p, i) => <li key={i}>{p}</li>)}</ul>
      {out.status === "held" && <p style={{ fontSize: 13, color: COLORS.muted, margin: "0 0 10px" }}>We've kept it for our team to look at.</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {out.status === "not_accepted" && <button style={primaryButton} onClick={onEdit}>Edit</button>}
        <button style={secondaryButton} onClick={onAgain}>Add another</button>
      </div>
    </div>
  );
}
