// "Ask the AI": for a search that matches no claim the team has reviewed.
// Shown only when AI answers are switched on (see docs/ai-double-check.md). Every answer is
// labeled "Summarized by AI", checked by a second AI and not by a person, shows its sources (PubMed studies
// and pages from trusted health websites), and can
// be reported. Nothing is sent to the AI until the person agrees (Apple guideline 5.1.2(i)).
import React, { useEffect, useState } from "react";
import { Bot, ExternalLink } from "lucide-react";
import { callApi, getApi } from "./lib/api.js";
import { supabase } from "./lib/supabase.js";
import ReportButton from "./ReportSheet.jsx";
import { relatedClaims } from "./lib/related.js";
import RewriteTools from "./RewriteTools.jsx";
import { COLORS, SANS, SERIF, ClaimRow, EvidenceMeter, SectionLabel, Verdict, primaryButton, secondaryButton } from "./ui.jsx";

export const CONSENT_TEXT =
  "To answer, MedCheck sends what you type, or a screenshot you choose, to Google's Gemini, an AI service. " +
  "It doesn't send your name or email, but a screenshot can show names or faces, so crop those out first. " +
  "The AI looks for answers only in PubMed, the U.S. National Library of Medicine's database of studies, and " +
  "trusted health websites such as MedlinePlus, the CDC, the NHS and Mayo Clinic. It only summarizes those " +
  "sources, and a second AI checks every sentence against them. If it passes, your question (never your name) " +
  "may be added to MedCheck as a claim labeled \"Summarized by AI\". No person reviews it first. " +
  "Google may keep what is sent and, on its free service, use it to improve its products, so don't type or " +
  "share anything personal. AI can be wrong, so this isn't medical advice.";

/** Asks the database whether AI answers are on. Off if anything goes wrong. */
export function useAiAnswersOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    // Asks the server, which checks both switches: AI_ANSWERS_ENABLED for this deployment, and the
    // database switch with a passed accuracy test.
    getApi("ai-consent", {}).then((d) => live && setOn(d.on === true), () => {});
    return () => { live = false; };
  }, []);
  return on;
}

const box = {
  marginTop: 14,
  paddingTop: 14,
  borderTop: `1px solid ${COLORS.border}`,
};

/** The one-time agreement before anything is sent to the AI. */
export function ConsentBox({ onAgree, onCancel }) {
  return (
    <div role="dialog" aria-labelledby="ai-consent-title">
      <h3 id="ai-consent-title" style={{ fontFamily: SERIF, fontSize: 16, margin: "0 0 6px", color: COLORS.dark }}>
        Before the AI answers
      </h3>
      <p style={{ margin: "0 0 10px" }}>{CONSENT_TEXT}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={primaryButton} onClick={onAgree}>I agree, ask the AI</button>
        <button style={secondaryButton} onClick={onCancel}>Not now</button>
      </div>
    </div>
  );
}

export const agreeToAi = () => callApi("ai-consent", { agree: true });

export default function AiAnswer({ query, user, onGoToAccount, topics = [], onOpenTopic, onClaimsAdded }) {
  const [state, setState] = useState({ step: "idle" });
  const claim = query.trim();
  useEffect(() => setState({ step: "idle" }), [claim]);
  if (claim.length < 5) return null;

  const ask = async () => {
    setState({ step: "asking" });
    try {
      const out = await callApi("ai-answer", { claim });
      setState({ step: "done", out });
      if (out.added_claim_id) onClaimsAdded?.();
    } catch (e) {
      if (e.message === "consent_needed") setState({ step: "consent" });
      else setState({ step: "error", error: e.message });
    }
  };
  const agree = async () => {
    setState({ step: "asking" });
    try {
      await agreeToAi();
      await ask();
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };

  if (!user) {
    return (
      <div style={box}>
        <p style={{ margin: "0 0 8px" }}>Sign in and the AI will search PubMed and trusted health sites for articles on this claim.</p>
        <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
      </div>
    );
  }
  if (state.step === "consent") {
    return <div style={box}><ConsentBox onAgree={agree} onCancel={() => setState({ step: "idle" })} /></div>;
  }
  if (state.step === "done") return <div style={box}><AnswerBody out={state.out} query={claim} topics={topics} onOpenTopic={onOpenTopic} /></div>;
  return (
    <div style={box}>
      <button style={primaryButton} onClick={ask} disabled={state.step === "asking"}>
        <Bot size={15} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-2px" }} />
        {state.step === "asking" ? "Searching PubMed and trusted health sites… this can take a minute" : "Search trusted health sites for this claim"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

/** A checked AI answer: rating, summary, and every source it used, linked. */
export function AnswerBody({ out, query = "", topics = [], onOpenTopic }) {
  const related = onOpenTopic ? relatedClaims(topics, query, null, 3) : [];
  if (out.status !== "ai_answer") {
    return (
      <div>
        <p role="status" style={{ margin: 0 }}>{out.message}</p>
        <Related related={related} onOpenTopic={onOpenTopic} />
      </div>
    );
  }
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
      {out.rating && <Verdict level={out.rating} />}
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
      <p style={{ fontWeight: 600, margin: "0 0 6px" }}>Sources the AI used</p>
      <ol style={{ listStyle: "none", padding: 0, margin: "0 0 6px" }}>
        {sources.map((s, i) => (
          <li key={s.url} style={{ marginBottom: 8 }}>
            <a
              href={s.url}
              target="_blank"
              rel="noreferrer"
              style={{ display: "flex", gap: 10, alignItems: "flex-start", textDecoration: "none", background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: "10px 12px", minHeight: 44 }}
            >
              <span aria-hidden="true" style={{ fontWeight: 700, color: COLORS.teal }}>{i + 1}</span>
              <span style={{ flex: 1 }}>
                <span style={{ display: "block", fontWeight: 600, color: COLORS.dark }}>{s.title}</span>
                <span style={{ display: "block", fontSize: 12, color: COLORS.muted }}>
                  {[s.pmid ? "PubMed study" : null, s.journal, s.year].filter(Boolean).join(" · ")}
                </span>
              </span>
              <ExternalLink size={14} color={COLORS.muted} aria-hidden="true" />
              <span className="sr-only">(opens in a new window)</span>
            </a>
          </li>
        ))}
      </ol>
      <p style={{ fontSize: 12, color: COLORS.muted, margin: "0 0 10px" }}>{out.credit}. This isn't medical advice.</p>
      {out.added_claim_id && (
        <div role="status" style={{ margin: "0 0 10px", padding: "10px 12px", borderRadius: 10, background: "#E6F3EF" }}>
          <p style={{ margin: "0 0 8px", fontWeight: 600 }}>This answer passed every check and was added to MedCheck's claims, labeled "Summarized by AI".</p>
          {onOpenTopic && <button style={secondaryButton} onClick={() => onOpenTopic({ id: out.added_claim_id })}>Open the new claim</button>}
        </div>
      )}
      {out.id && <RewriteTools target={{ answer: out.id }} />}
      {out.id && <ReportButton aiDraftId={out.id} />}
      <Related related={related} onOpenTopic={onOpenTopic} />
    </section>
  );
}

function Related({ related, onOpenTopic }) {
  if (!related.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <SectionLabel>Related claims the team reviewed</SectionLabel>
      {related.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)}
    </div>
  );
}
