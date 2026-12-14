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
import { COLORS, SERIF, ClaimRow, SectionLabel, primaryButton, secondaryButton } from "./ui.jsx";
import { NotifyButton } from "./WaitingClaims.jsx";

export const CONSENT_TEXT =
  "To answer, MedCheck sends what you type, or a screenshot you choose, to Google's Gemini, an AI service. " +
  "It doesn't send your name or email, but a screenshot can show names or faces, so crop those out first. " +
  "The AI looks for answers only in PubMed, the U.S. National Library of Medicine's database of studies, and " +
  "trusted health websites such as MedlinePlus, the CDC, the NHS and Mayo Clinic. It only summarizes those " +
  "sources, and a second AI checks every sentence against them. Then a person on the MedCheck team reviews it. " +
  "If they approve it, your question (never your name) is added to MedCheck as a claim labeled \"Drafted with AI help, checked by the MedCheck team\". " +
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

export default function AiAnswer({ query, user, onGoToAccount, topics = [], onOpenTopic }) {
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
        {state.step === "asking" ? "Searching PubMed and trusted health sites… this can take a few minutes" : "Search trusted health sites for this claim"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

/** What the AI search sends back. No AI rating is shown here: a draft that passed every check waits
 *  for a team member to approve it, and only then appears in the claims list. */
export function AnswerBody({ out, query = "", topics = [], onOpenTopic }) {
  const related = onOpenTopic ? relatedClaims(topics, query, null, 3) : [];
  return (
    <div>
      <p role="status" style={{ margin: 0 }}>{out.message}</p>
      <NotifyButton claimId={out.claim_id} claim={query} />
      <Related related={related} onOpenTopic={onOpenTopic} />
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
