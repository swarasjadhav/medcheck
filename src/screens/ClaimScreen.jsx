// The evidence page for one claim: the claim, its rating, a simple explanation, what the research says,
// the evidence behind it, the references, then the limits.
import React from "react";
import { AlertTriangle, Bot, ChevronRight, CircleAlert, RefreshCw, SearchX, Square, Volume2 } from "lucide-react";
import ReportButton from "../ReportSheet.jsx";
import { ClaimResearch } from "../ResearchDetails.jsx";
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
  Reference,
  ReviewedBy,
  SaveButton,
  ShareButton,
  primaryButton,
  secondaryButton,
} from "../ui.jsx";

const REFERENCES_SHOWN = 5;

function formatDate(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}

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

function References({ sources }) {
  const [all, setAll] = React.useState(false);
  return (
    <>
      <ol className="card reference-list">
        {(all ? sources : sources.slice(0, REFERENCES_SHOWN)).map((s, i) => <Reference key={i} source={s} number={i + 1} />)}
      </ol>
      {!all && sources.length > REFERENCES_SHOWN && <button type="button" className="text-button" onClick={() => setAll(true)}>Show all {sources.length} references</button>}
      {sources.some((s) => s.pmid) && <p className="meta" style={{ margin: "10px 0 0" }}>Study details from PubMed, courtesy of the U.S. National Library of Medicine.</p>}
    </>
  );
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

export default function ClaimScreen({ topic, onBack, saved, onToggleSave, onOpenHowWeRate, topics = [], onOpenTopic }) {
  const aiOn = useAiAnswersOn();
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
  const parts = [
    ["answer", "Simple explanation"],
    ["research", "What the research says"],
    ["evidence", "Supporting evidence"],
    ["references", "Scientific references"],
    (topic.limitations || topic.wouldChange) && ["limits", "Limits and uncertainties"],
  ].filter(Boolean);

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
            {topic.reviewedOn && topic.checkedBy !== "ai_checker" && <span className="meta">Last reviewed {formatDate(topic.reviewedOn)}</span>}
          </div>
          {topic.checkedBy === "ai_checker" && (
            <div role="note" className="ai-card" style={{ display: "flex", gap: 10, marginBottom: 16, fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
              <Bot size={18} color={COLORS.infoText} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <span>
                <strong>Summarized by AI</strong> from the sources listed below. No one on our team has checked it line by line, so tap Report if anything looks wrong.
              </span>
            </div>
          )}

          <RatingPanel level={topic.verdict} onOpenHowWeRate={onOpenHowWeRate} />

          <Part id="answer" title="Simple explanation">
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

          <Part id="research" title="What the research says">
            <p>{topic.explanation}</p>
          </Part>

          <Part id="evidence" title="Supporting evidence">
            {kinds.length > 0 ? (
              <ul className="card study-kinds" aria-label="Studies behind this rating">
                {kinds.map((k) => <li key={k.type}><b>{k.count}</b><span style={{ fontWeight: 600, color: COLORS.dark }}>{k.name}</span><br />{k.means}</li>)}
              </ul>
            ) : (
              <p>This rating rests on {topic.sources.length === 1 ? "the source" : `the ${topic.sources.length} sources`} listed below.</p>
            )}
            <ClaimResearch topic={topic} saved={saved} onToggleSave={onToggleSave} />
          </Part>

          <Part id="references" title="Scientific references">
            <References sources={topic.sources} key={topic.id} />
          </Part>

          {(topic.limitations || topic.wouldChange) && (
            <Part id="limits" title="Limits and uncertainties">
              <div className="card limits">
                {topic.limitations && <div><CircleAlert size={19} aria-hidden="true" /><h3>What to keep in mind</h3><p>{topic.limitations}</p></div>}
                {topic.wouldChange && <div><RefreshCw size={18} aria-hidden="true" /><h3>What would change this rating</h3><p>{topic.wouldChange}</p></div>}
              </div>
            </Part>
          )}

          <ReportButton claimId={topic.id} />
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
