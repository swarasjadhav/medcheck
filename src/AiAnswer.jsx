// "Ask the AI": for a search that matches no claim the team has reviewed.
// Shown only when AI answers are switched on (see docs/ai-double-check.md). Every answer is
// labeled "Summarized by AI", checked by a second AI and not by a person, shows its sources (PubMed studies
// and pages from trusted health websites), and can
// be reported. Nothing is sent to the AI until the person agrees (Apple guideline 5.1.2(i)).
import React, { useEffect, useState } from "react";
import { Bot, ExternalLink } from "lucide-react";
import { callApi } from "./lib/api.js";
import { supabase } from "./lib/supabase.js";
import ReportButton from "./ReportSheet.jsx";
import { COLORS, SANS, SERIF, EvidenceMeter, primaryButton, secondaryButton } from "./ui.jsx";

export const CONSENT_TEXT =
  "To answer, MedCheck sends the words you typed to Anthropic's Claude, an AI service. " +
  "It doesn't send your name or email. The AI searches PubMed, the U.S. National Library of Medicine's " +
  "database of studies, and trusted health websites such as MedlinePlus, the CDC, the NHS and Mayo Clinic " +
  "(Anthropic runs that web search). The AI only summarizes those sources, and a second AI checks every " +
  "sentence against them. If it passes, your question (never your name) may be added to MedCheck as a claim " +
  "labeled \"Summarized by AI\". No person reviews it first. AI can be wrong, so this isn't medical advice.";

/** Asks the database whether AI answers are on. Off if anything goes wrong. */
export function useAiAnswersOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    if (!supabase) return undefined;
    supabase.rpc("ai_answers_enabled").then(({ data }) => live && setOn(data === true), () => {});
    return () => { live = false; };
  }, []);
  return on;
}

const box = {
  marginTop: 14,
  paddingTop: 14,
  borderTop: `1px solid ${COLORS.border}`,
};

export default function AiAnswer({ query, user, onGoToAccount }) {
  const [state, setState] = useState({ step: "idle" });
  const claim = query.trim();
  useEffect(() => setState({ step: "idle" }), [claim]);
  if (claim.length < 5) return null;

  const ask = async () => {
    setState({ step: "asking" });
    try {
      const out = await callApi("ai-answer", { claim });
      setState({ step: "done", out });
    } catch (e) {
      if (e.message === "consent_needed") setState({ step: "consent" });
      else setState({ step: "error", error: e.message });
    }
  };
  const agree = async () => {
    setState({ step: "asking" });
    try {
      await callApi("ai-consent", { agree: true });
      await ask();
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };

  if (!user) {
    return (
      <div style={box}>
        <p style={{ margin: "0 0 8px" }}>Sign in to ask the AI to look for studies on this claim.</p>
        <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
      </div>
    );
  }
  if (state.step === "consent") {
    return (
      <div style={box} role="dialog" aria-labelledby="ai-consent-title">
        <h3 id="ai-consent-title" style={{ fontFamily: SERIF, fontSize: 16, margin: "0 0 6px", color: COLORS.dark }}>
          Before the AI answers
        </h3>
        <p style={{ margin: "0 0 10px" }}>{CONSENT_TEXT}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={primaryButton} onClick={agree}>I agree, ask the AI</button>
          <button style={secondaryButton} onClick={() => setState({ step: "idle" })}>Not now</button>
        </div>
      </div>
    );
  }
  if (state.step === "done") return <div style={box}><AnswerBody out={state.out} /></div>;
  return (
    <div style={box}>
      <button style={secondaryButton} onClick={ask} disabled={state.step === "asking"}>
        <Bot size={15} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-2px" }} />
        {state.step === "asking" ? "The AI is reading studies… this can take a minute" : "Ask the AI to look for studies"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

function AnswerBody({ out }) {
  if (out.status !== "ai_answer") return <p role="status" style={{ margin: 0 }}>{out.message}</p>;
  const sources = out.sources || [];
  const cite = (line) => [
    ...(line.pmids || []).map((p) => sources.findIndex((s) => s.pmid === p) + 1),
    ...(line.sites || []).map((id) => sources.findIndex((s) => s.site_id === id) + 1),
  ].filter((n) => n > 0);
  return (
    <section aria-label="AI answer" style={{ fontFamily: SANS, color: COLORS.dark }}>
      <p style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: "0 0 10px", padding: "4px 10px", borderRadius: 999, background: "#F1ECE2", fontSize: 12, fontWeight: 700 }}>
        <Bot size={13} aria-hidden="true" /> {out.label}
      </p>
      {out.rating && <EvidenceMeter level={out.rating} />}
      {out.short && <p style={{ fontFamily: SERIF, fontSize: 16, margin: "10px 0" }}>{out.short}</p>}
      <ul style={{ paddingLeft: 20, margin: "0 0 10px" }}>
        {(out.sentences || []).map((s, i) => (
          <li key={i}>{s.text} <sup aria-label={`Sources ${cite(s).join(", ")}`}>{cite(s).map((n) => `[${n}]`).join("")}</sup></li>
        ))}
      </ul>
      {out.limitations?.length > 0 && (
        <>
          <p style={{ fontWeight: 600, margin: "0 0 4px" }}>Limits of this evidence</p>
          <ul style={{ paddingLeft: 20, margin: "0 0 10px" }}>
            {out.limitations.map((s, i) => <li key={i}>{s.text}</li>)}
          </ul>
        </>
      )}
      {out.would_change && <p style={{ margin: "0 0 10px" }}><strong>What would change this:</strong> {out.would_change}</p>}
      <p style={{ fontWeight: 600, margin: "0 0 4px" }}>Sources</p>
      <ol style={{ paddingLeft: 20, margin: "0 0 6px" }}>
        {sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal }}>
              {s.title} <ExternalLink size={12} aria-hidden="true" />
              <span className="sr-only">(opens in a new window)</span>
            </a>{" "}
            <span style={{ color: COLORS.muted }}>{[s.journal, s.year].filter(Boolean).join(", ")}</span>
          </li>
        ))}
      </ol>
      <p style={{ fontSize: 12, color: COLORS.muted, margin: "0 0 10px" }}>{out.credit}. This isn't medical advice.</p>
      {out.id && <ReportButton aiDraftId={out.id} />}
    </section>
  );
}
