// "Ask the AI": for a search that matches no claim the team has reviewed.
// Shown only when AI answers are switched on (see docs/ai-double-check.md). The AI drafts a rating
// from PubMed studies and trusted health websites, a second AI checks it, and then it waits for a
// team member. Nothing the AI wrote is shown until a person approves it; then it appears in the
// claims list labeled "Drafted with AI help, checked by the MedCheck team". Nothing is sent to the AI until the person agrees
// (Apple guideline 5.1.2(i)).
import React, { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { callApi, getApi } from "./lib/api.js";
import { supabase } from "./lib/supabase.js";
import { relatedClaims } from "./lib/related.js";
import { COLORS, SERIF, ClaimRow, SectionLabel, Verdict, primaryButton, secondaryButton } from "./ui.jsx";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { NotifyButton } from "./WaitingClaims.jsx";
import { Refs } from "./ResearchSummary.jsx";
import { IncompleteNote, ResearchFolds, VerdictCard } from "./ResearchDetails.jsx";

export const CONSENT_TEXT =
  "To answer, MedCheck sends what you type, or a screenshot you choose, to Google's Gemini, an AI service. " +
  "It doesn't send your name or email, but a screenshot can show names or faces, so crop those out first. " +
  "The AI may suggest scientific names for the words you type. MedCheck's own code then does all the searching, in research databases " +
  "(PubMed, Europe PMC, MedlinePlus, ClinicalTrials.gov and sometimes OpenAlex) and on trusted health websites through a web search service " +
  "(Tavily). Those services get the words you type or the suggested names. " +
  "The AI summarizes what was found, our code works out the rating, and a second AI checks every sentence against the sources. " +
  "Your question (never your name) and its rating go to the MedCheck team, who may add it to MedCheck for everyone. " +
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

/** Whether the short summaries by Claude are on (ShortSummary.jsx). Off if anything goes wrong. */
export function useSummariesOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    getApi("ai-consent", {}).then((d) => live && setOn(d.summaries === true), () => {});
    return () => { live = false; };
  }, []);
  return on;
}

/** Wait before the one automatic retry of a search that didn't finish. */
const RETRY_MS = 45_000;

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
        <button type="button" style={primaryButton} onClick={onAgree}>I agree, ask the AI</button>
        <button type="button" style={secondaryButton} onClick={onCancel}>Not now</button>
      </div>
    </div>
  );
}

export const agreeToAi = () => callApi("ai-consent", { agree: true });

export default function AiAnswer({ query, user, onGoToAccount, topics = [], onOpenTopic, autoStart = false, onClaimsAdded }) {
  const [state, setState] = useState({ step: "idle" });
  const claim = query.trim();
  useEffect(() => setState({ step: "idle" }), [claim]);
  // Started for the person when they already asked (the big button above the sources).
  useEffect(() => { if (autoStart && user && claim.length >= 5) ask(); }, [autoStart, claim]); // eslint-disable-line react-hooks/exhaustive-deps
  // A database that was busy a moment ago often answers the next time, so one more try is automatic.
  useEffect(() => {
    if (state.step !== "done" || state.out.status !== "incomplete_search" || state.retried) return undefined;
    const t = setTimeout(() => ask(true), RETRY_MS);
    return () => clearTimeout(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  async function ask(retried = false) {
    setState({ step: "asking" });
    try {
      const out = await callApi("ai-answer", { claim });
      setState({ step: "done", out, retried });
      // Added to MedCheck: reload the claims so it shows up in the Feed and search right away.
      if (out.status === "added") onClaimsAdded?.();
    } catch (e) {
      if (e.message === "consent_needed") setState({ step: "consent" });
      else setState({ step: "error", error: e.message });
    }
  }
  if (claim.length < 5) return null;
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
        <p style={{ margin: "0 0 8px" }}>Sign in and the AI will summarize these articles and rate the claim.</p>
        <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
      </div>
    );
  }
  if (state.step === "consent") {
    return <div style={box}><ConsentBox onAgree={agree} onCancel={() => setState({ step: "idle" })} /></div>;
  }
  if (state.step === "done") return <div style={box}><AnswerBody out={state.out} onRetry={() => ask(true)} query={claim} topics={topics} onOpenTopic={onOpenTopic} /></div>;
  return (
    <div style={box}>
      <button style={primaryButton} onClick={() => ask()} disabled={state.step === "asking"}>
        <Bot size={15} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-2px" }} />
        {state.step === "asking" ? "Working out a checked rating… this can take a few minutes" : "Get a checked rating for this claim"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

/** What the AI search sends back. No AI rating is shown here: a draft that passed every check waits
 *  for a team member to approve it, and only then appears in the claims list. */
export function AnswerBody({ out, onRetry = null, query = "", topics = [], onOpenTopic }) {
  const related = onOpenTopic ? relatedClaims(topics, query, null, 3, { strict: true }) : [];
  if (out.status === "incomplete_search") return <IncompleteNote text={out.message} onRetry={onRetry} />;
  if (out.answer && EVIDENCE_LEVELS[out.answer.rating]) {
    return (
      <div>
        {out.status === "added" && (
          <p role="status" style={{ margin: "0 0 10px", padding: "10px 12px", borderRadius: 10, background: COLORS.goodBg, color: COLORS.teal, fontWeight: 700 }}>
            Added to MedCheck: this claim is now in the app for everyone.
          </p>
        )}
        <AiSummary answer={out.answer} claim={query} />
        <NotifyButton claimId={out.claim_id} claim={query} />
        <Related related={related} onOpenTopic={onOpenTopic} />
      </div>
    );
  }
  return (
    <div>
      <p role="status" style={{ margin: 0 }}>{out.message}</p>
      <NotifyButton claimId={out.claim_id} claim={query} />
      <ResearchFolds research={out.research} claim={query} />
      <Related related={related} onOpenTopic={onOpenTopic} />
    </div>
  );
}

const SAFE_REF = /^https:\/\//;

/** A checked AI summary, shown before the team reviews it. The rating comes from code, every line
 *  names the numbered sources it came from, and the label says plainly that no person has checked it. */
export function AiSummary({ answer, claim = "" }) {
  const sources = (answer.sources || []).filter((s) => SAFE_REF.test(String(s.url)));
  return (
    <div role="status">
      <p style={{ margin: "0 0 12px" }}><span className="ai-tag" style={{ borderRadius: 12 }}><Bot size={14} style={{ flexShrink: 0 }} aria-hidden="true" /> {answer.label}</span></p>
      {answer.assessment ? <VerdictCard assessment={answer.assessment} /> : (
        <Verdict level={answer.rating} />
      )}
      <p style={{ margin: "0 0 8px", fontWeight: 600, color: COLORS.dark }}>{answer.short}</p>
      {answer.sentences.map((l, i) => <p key={i} style={{ margin: "0 0 6px" }}>{l.text}<Refs refs={l.refs} prefix="ai-src" /></p>)}
      {answer.limitations?.length > 0 && (
        <div style={{ margin: "14px 0", padding: "12px 14px", borderRadius: 12, background: COLORS.warnBg, color: COLORS.warnText }}>
          <strong style={{ display: "block", marginBottom: 4 }}>What to keep in mind</strong>
          {answer.limitations.map((l, i) => <p key={i} style={{ margin: "0 0 6px" }}>{l.text}<Refs refs={l.refs} prefix="ai-src" /></p>)}
        </div>
      )}
      <SectionLabel>Sources the AI used</SectionLabel>
      <ol style={{ margin: "0 0 8px", paddingLeft: 20 }}>
        {sources.map((s, i) => (
          <li key={s.url} id={`ai-src-${i + 1}`} style={{ marginBottom: 4, scrollMarginTop: 80 }}>
            <a href={s.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal }}>{s.title}</a>
            <span style={{ fontSize: 12, color: COLORS.muted }}> {[s.study_type, s.journal, s.year].filter(Boolean).join(", ")}</span>
          </li>
        ))}
      </ol>
      <ResearchFolds research={answer.research} assessment={answer.assessment} claim={claim} />
      <p style={{ margin: 0, fontSize: 12, color: COLORS.muted }}>AI can be wrong. This is for education only, not medical advice.</p>
    </div>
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
