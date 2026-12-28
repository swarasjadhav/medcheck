// What a search shows for a claim MedCheck hasn't rated, before the list of articles: the closest claim we
// have rated, how much research there is, what the best studies said in their own words, and a button to
// ask the team to check it. No AI, and never a rating or a hint of one: the counts and the quotes come
// from the server's search (api/_lib/key-findings.ts, lib/research-view.js).
import React, { useState } from "react";
import { ArrowUpRight, ClipboardCheck, ExternalLink, Quote } from "lucide-react";
import { claimProblem } from "./lib/claim-check.js";
import { hasPersonalDetails } from "./lib/add-claim.js";
import { requestClaim } from "./lib/reports.js";
import { evidenceSummary } from "./lib/research-view.js";
import { isTrustedLink } from "./lib/trusted-sites.js";
import { ClaimRow, primaryButton } from "./ui.jsx";

/** A rated claim close to the question, but not the same question. */
export function ClosestClaim({ topic, onOpen }) {
  return (
    <section aria-labelledby="closest-title" className="page-section closest-claim">
      <h2 id="closest-title">The closest claim we've checked</h2>
      <ClaimRow topic={topic} onOpen={onOpen} />
      <p className="meta">It isn't exactly what you asked, so its rating may not fit your question.</p>
    </section>
  );
}

/** "How much research there is": counts of the closest papers by kind. */
export function EvidenceSummary({ research }) {
  const s = evidenceSummary(research);
  if (!s) return null;
  return (
    <section aria-label="How much research there is" className="card evidence-sum">
      <h3>How much research there is</h3>
      <ul>
        {s.counts.map((c) => (
          <li key={c.id}><b>{c.count}</b><span><strong>{c.label}</strong><span className="meta">{c.means}</span></span></li>
        ))}
      </ul>
      <p>{s.note}</p>
      <p className="meta">
        These are the closest papers our search found{s.newest ? `, the newest from ${s.newest}` : ""}. They mention what's in this claim, but some may test something a little different.
      </p>
    </section>
  );
}

/** "What the studies said": one sentence from each, word for word. */
export function StudyFindings({ findings = [] }) {
  const list = findings.filter((f) => isTrustedLink(f.url) && f.quote);
  if (!list.length) return null;
  return (
    <section aria-labelledby="said-title" className="study-findings">
      <h3 id="said-title" className="section-heading">What the studies said</h3>
      <ul className="card">
        {list.map((f) => (
          <li key={f.url}>
            <span className="meta kind"><Quote size={14} aria-hidden="true" /> {[f.kind, f.year].filter(Boolean).join(" · ")}</span>
            <blockquote cite={f.url}>{f.quote}</blockquote>
            <a href={f.url} target="_blank" rel="noreferrer">
              {f.title} <ExternalLink size={12} aria-hidden="true" /><span className="sr-only">(opens in a new window)</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="meta">
        Each line is copied from the study's own summary. We pick them by the kind of study and how close it is to your claim, not by what it found, so they can disagree. This isn't a MedCheck rating.
      </p>
    </section>
  );
}

/** Sends the claim to the team's Review > Requests list. Needs an account, so the list can't be flooded. */
export function GetChecked({ claim, user, onGoToAccount }) {
  const text = claim.trim();
  const [state, setState] = useState({ step: "idle" });
  if (text.length < 5 || claimProblem(text)) return null;
  const send = async () => {
    if (hasPersonalDetails(text)) {
      setState({ step: "error", error: "Please leave out names, ages, phone numbers and other personal details, then search again." });
      return;
    }
    setState({ step: "sending" });
    try {
      await requestClaim(text.slice(0, 200));
      setState({ step: "sent" });
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };
  if (state.step === "sent") {
    return (
      <div className="card get-checked" role="status">
        <span className="status-icon"><ClipboardCheck size={21} aria-hidden="true" /></span>
        <div><h3>Sent to our team</h3><p>Thank you. If they rate it, you'll see the rating when you search for this claim again.</p></div>
      </div>
    );
  }
  return (
    <div className="card get-checked">
      <span className="status-icon"><ClipboardCheck size={21} aria-hidden="true" /></span>
      <div>
        <h3>Want a real rating?</h3>
        <p>Our team can read the studies and rate this claim. {user ? "Only the claim is sent." : "You need a free account to ask."}</p>
        <button type="button" onClick={user ? send : onGoToAccount} disabled={state.step === "sending"} style={primaryButton}>
          {state.step === "sending" ? "Sending…" : user ? "Get this checked" : <>Sign in to get this checked <ArrowUpRight size={16} aria-hidden="true" /></>}
        </button>
        {state.step === "error" && <p role="alert" className="error">{state.error}</p>}
      </div>
    </div>
  );
}
