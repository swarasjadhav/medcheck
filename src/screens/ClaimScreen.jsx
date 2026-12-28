// The page for one claim: the claim, its rating, the short answer, why it has that rating, what the
// research says, the kinds of evidence, every source, then who reviewed it and what changed.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bot, ChevronRight, SearchX, Square, Volume2 } from "lucide-react";
import ReportButton from "../ReportSheet.jsx";
import { ClaimResearch } from "../ResearchDetails.jsx";
import { CitedText, ReviewRecord, sourceId, Sources, WhyRating } from "../ClaimEvidence.jsx";
import { callApi } from "../lib/api.js";
import RewriteTools from "../RewriteTools.jsx";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import { relatedClaims } from "../lib/related.js";
import { studyKinds } from "../lib/study-kinds.js";
import { EVIDENCE_LEVELS, LEVEL_DEFINITIONS } from "../evidence-levels.js";
import { canSpeak, speak, stopSpeaking, warmUpVoices } from "../lib/speech.js";
import {
  BackButton,
  COLORS,
  ClaimRow,
  Disclaimer,
  EmptyState,
  LevelIcon,
  LevelSteps,
  ReviewedBy,
  SaveButton,
  ShareButton,
  primaryButton,
  secondaryButton,
} from "../ui.jsx";

// Reads the claim page aloud with the phone's or browser's own voice (no data leaves the device).
function ListenButton({ topic }) {
  const [speaking, setSpeaking] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    warmUpVoices();
    return () => stopSpeaking();
  }, []);
  if (!canSpeak()) return null;
  const toggle = () => {
    setError("");
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const level = EVIDENCE_LEVELS[topic.verdict];
    const text = [topic.claim, `Rating: ${level ? level.label : topic.verdict}.`, topic.explanation,
      topic.limitations && `Limitations: ${topic.limitations}`].filter(Boolean).join(" ");
    setSpeaking(true);
    speak(text, {
      onEnd: () => setSpeaking(false),
      onError: (message) => { setSpeaking(false); setError(message); },
    });
  };
  return (
    <div>
      <button
        onClick={toggle}
        aria-pressed={speaking}
        style={{ ...secondaryButton, padding: "0 14px" }}
      >
        {speaking ? <Square size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
        {speaking ? "Stop reading" : "Listen"}
      </button>
      {error && <p role="alert" style={{ fontSize: 13, color: COLORS.rust, margin: "6px 0 0" }}>{error}</p>}
    </div>
  );
}

/** The rating, big and always in the same place: its name, where it sits on the scale, and what it means. */
function RatingPanel({ level, onOpenHowWeRate }) {
  return (
    <section aria-label="Evidence rating" className={`card verdict-panel level-${level}`}>
      <div className="verdict-main">
        <p className="verdict-name"><LevelIcon level={level} size={26} /> {EVIDENCE_LEVELS[level].label}</p>
        <LevelSteps level={level} />
        <div className="ends" aria-hidden="true"><span>Contradicts the claim</span><span>Supports it strongly</span></div>
      </div>
      <div className="verdict-note">
        {LEVEL_DEFINITIONS[level]}
        <div><button type="button" className="text-button" onClick={onOpenHowWeRate}>How we rate evidence <ChevronRight size={15} aria-hidden="true" /></button></div>
      </div>
    </section>
  );
}

/** The server's record of a claim: null while it loads, {} when there isn't one. */
function useEvidence(id) {
  const [evidence, setEvidence] = useState(null);
  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setEvidence(null);
    callApi("check-sources", { evidence: id }).then((out) => live && setEvidence(out), () => live && setEvidence({}));
    return () => { live = false; };
  }, [id]);
  return evidence;
}

/** Authors, dates and quotes for the claim's PubMed studies: { step, list, error, retry }. */
function useStudies(topic) {
  const [state, setState] = useState({ step: "idle" });
  const [tries, setTries] = useState(0);
  const id = topic?.sources.some((s) => s.pmid) ? topic.id : null;
  useEffect(() => {
    if (!id) { setState({ step: "idle" }); return undefined; }
    let live = true;
    setState({ step: "loading" });
    callApi("check-sources", { studies: id }).then((out) => live && setState({ step: "done", list: out.studies }),
      () => live && setState({ step: "error", error: "We couldn't load the study details. The links still work." }));
    return () => { live = false; };
  }, [id, tries]);
  return { ...state, retry: useCallback(() => setTries((n) => n + 1), []) };
}

const jumpTo = (id) => {
  const el = document.getElementById(id);
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
  el?.querySelector("h2")?.focus({ preventScroll: true });
};

function Part({ id, title, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="claim-part">
      <h2 id={`${id}-title`} tabIndex={-1} className="section-heading" style={{ outline: "none" }}>{title}</h2>
      {children}
    </section>
  );
}

export default function ClaimScreen({ topic: claim, onBack, saved, onToggleSave, onOpenHowWeRate, topics = [], onOpenTopic }) {
  const aiOn = useAiAnswersOn();
  const evidence = useEvidence(claim?.id);
  const studies = useStudies(claim);
  // The saved source list doesn't always say what kind of study each one is. PubMed's record fills that in.
  const topic = useMemo(() => {
    const kind = new Map((studies.list ?? []).map((s) => [s.pmid, s.type]));
    return claim && { ...claim, sources: claim.sources.map((s) => ({ ...s, type: kind.get(s.pmid) ?? s.type })) };
  }, [claim, studies.list]);
  const [allSources, setAllSources] = useState(false);
  useEffect(() => setAllSources(false), [topic?.id]);
  if (!topic) {
    return (
      <div className="page">
        <EmptyState as="h1" icon={SearchX} title="We couldn't find that claim" action={<button type="button" onClick={onBack} style={primaryButton}>See all claims</button>}>
          The link may be mistyped, or the claim may have moved.
        </EmptyState>
      </div>
    );
  }

  const kinds = studyKinds(topic.sources);
  const related = onOpenTopic ? relatedClaims(topics, `${topic.claim} ${(topic.aliases || []).join(" ")}`, topic.id, 3) : [];
  const heard = (topic.aliases || []).slice(0, 3);
  // A source number in the text opens the full list if it has to, then goes to that source.
  const openSource = (n) => {
    setAllSources(true);
    setTimeout(() => {
      const el = document.getElementById(sourceId(n));
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector("a")?.focus({ preventScroll: true });
    }, 30);
  };
  const parts = [
    ["answer", "The short answer"],
    ["why", "Why this rating?"],
    ["research", "What the research says"],
    ["evidence", "Kinds of evidence"],
    ["references", "Sources"],
    ["review", "Review record"],
  ];

  return (
    <div className="page claim-page" key={topic.id}>
      <div className="claim-bar">
        <BackButton onClick={onBack} />
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ShareButton topic={topic} />
          <SaveButton topic={topic} saved={saved} onToggle={onToggleSave} />
        </div>
      </div>

      <div className="claim-layout">
        <article style={{ minWidth: 0 }}>
          <span className="meta">Medical claim</span>
          <h1 className="claim-title">{topic.claim}</h1>
          <div className="claim-tags">
            <ReviewedBy topic={topic} />
          </div>
          {heard.length > 0 && <p className="heard">People also ask: {heard.map((x) => `“${x}”`).join(", ")}</p>}
          {topic.checkedBy === "ai_checker" && (
            <div role="note" className="ai-card" style={{ display: "flex", gap: 10, marginBottom: 16, fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
              <Bot size={18} color={COLORS.infoText} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <span>
                <strong>This claim is under review.</strong> An AI summarized it from the sources below, and no one on our team has checked it line by line yet. Tap Report if anything looks wrong.
              </span>
            </div>
          )}

          <RatingPanel level={topic.verdict} onOpenHowWeRate={onOpenHowWeRate} />

          <Part id="answer" title="The short answer">
            <p className="lead">{topic.short}</p>
            {topic.caution && (
              <div role="note" style={{ display: "flex", gap: 10, background: COLORS.warnBg, border: `1px solid ${COLORS.warnLine}`, borderRadius: 14, padding: "14px 16px", marginBottom: 14 }}>
                <AlertTriangle size={18} color={COLORS.rust} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <span style={{ fontSize: 14.5, color: COLORS.warnText, lineHeight: 1.55 }}>
                  <span className="sr-only">Safety warning: </span>
                  {topic.caution}
                </span>
              </div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 8 }}>
              <ListenButton topic={topic} />
              {aiOn && <RewriteTools key={topic.id} target={{ claim: topic.id }} />}
            </div>
          </Part>

          <Part id="why" title="Why this rating?">
            <WhyRating topic={topic} evidence={evidence} onOpen={openSource} />
          </Part>

          <Part id="research" title="What the research says">
            <CitedText topic={topic} notes={evidence?.notes} onOpen={openSource} />
          </Part>

          <Part id="evidence" title="Kinds of evidence">
            {kinds.length > 0 ? (
              <ul className="card study-kinds" aria-label="Studies behind this rating">
                {kinds.map((k) => <li key={k.type}><b>{k.count}</b><span style={{ fontWeight: 600, color: COLORS.dark }}>{k.name}</span><br />{k.means}</li>)}
              </ul>
            ) : (
              <p>This rating rests on {topic.sources.length === 1 ? "the source" : `the ${topic.sources.length} sources`} listed below.</p>
            )}
            <ClaimResearch topic={topic} evidence={evidence} saved={saved} onToggleSave={onToggleSave} />
          </Part>

          <Part id="references" title="Sources">
            <Sources topic={topic} notes={evidence?.notes} studies={studies} all={allSources} onAll={() => setAllSources(true)} onRetry={studies.retry} />
          </Part>

          <Part id="review" title="Review record">
            <ReviewRecord key={topic.id} topic={topic} evidence={evidence}>
              <ReportButton claimId={topic.id} />
            </ReviewRecord>
          </Part>
          {/* Other checked claims that share words with this one. Worked out on the device, no AI, free. */}
          {related.length > 0 && (
            <section aria-labelledby="related-title" className="page-section" style={{ marginTop: 32 }}>
              <h2 id="related-title">Related claims</h2>
              {related.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)}
            </section>
          )}
          <Disclaimer />
        </article>

        <aside className="claim-side">
          <nav aria-label="On this page">
            <p className="meta" style={{ margin: "0 0 10px" }}>On this page</p>
            {parts.map(([id, title]) => <button key={id} type="button" onClick={() => jumpTo(id)}>{title}</button>)}
          </nav>
        </aside>
      </div>
    </div>
  );
}
