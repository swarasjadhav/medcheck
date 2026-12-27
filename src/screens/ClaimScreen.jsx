// The evidence page for one claim.
import React from "react";
import { ChevronLeft, ChevronRight, ExternalLink, AlertTriangle, Bot, Volume2, Square } from "lucide-react";
import ReportButton from "../ReportSheet.jsx";
import { ClaimResearch } from "../ResearchDetails.jsx";
import RewriteTools from "../RewriteTools.jsx";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import { relatedClaims } from "../lib/related.js";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import { canSpeak, speak, stopSpeaking, warmUpVoices } from "../lib/speech.js";
import {
  COLORS,
  LEVEL_COLORS,
  SANS,
  SERIF,
  Disclaimer,
  EvidenceMeter,
  SaveButton,
  SectionLabel,
  ShareButton,
  ClaimRow,
  secondaryButton,
} from "../ui.jsx";

function formatDate(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}

// Who checked this claim, said plainly. AI-written claims are always labeled.
export function reviewLabel(topic) {
  if (topic.checkedBy === "ai_checker") return "Summarized by AI";
  if (topic.aiAssisted) return "Drafted with AI help, checked by the MedCheck team";
  return "Reviewed by the MedCheck student team";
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
    <div style={{ marginBottom: 16 }}>
      <button
        onClick={toggle}
        aria-pressed={speaking}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: `1px solid ${COLORS.border}`, borderRadius: 999, padding: "6px 14px", minHeight: 44, cursor: "pointer", fontFamily: SANS, fontSize: 13, color: COLORS.dark }}
      >
        {speaking ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
        {speaking ? "Stop reading" : "Listen"}
      </button>
      {error && <p role="alert" style={{ fontFamily: SANS, fontSize: 13, color: COLORS.rust, margin: "6px 0 0" }}>{error}</p>}
    </div>
  );
}

function NotFound({ onBack }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        fontFamily: SANS,
        color: COLORS.muted,
        fontSize: 14,
        lineHeight: 1.6,
        padding: 24,
        textAlign: "center",
        background: COLORS.bg,
      }}
    >
      <h1 style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: COLORS.dark, margin: 0 }}>
        We couldn't find that claim
      </h1>
      The link may be mistyped, or the claim may have moved.
      <button onClick={onBack} style={{ ...secondaryButton, borderColor: COLORS.teal, color: COLORS.teal }}>
        Go to the feed
      </button>
    </div>
  );
}

export default function ClaimScreen({ topic, onBack, saved, onToggleSave, onOpenHowWeRate, topics = [], onOpenTopic }) {
  const aiOn = useAiAnswersOn();
  if (!topic) return <NotFound onBack={onBack} />;

  const colors = LEVEL_COLORS[topic.verdict];

  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          padding: "16px 16px 0",
        }}
      >
        <button
          onClick={onBack}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            background: "none",
            border: "none",
            cursor: "pointer",
            color: COLORS.muted,
            fontFamily: SANS,
            fontSize: 14,
            padding: 6,
            minHeight: 44,
            minWidth: 44,
          }}
        >
          <ChevronLeft size={18} aria-hidden="true" />
          Back
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ShareButton topic={topic} />
          <SaveButton topic={topic} saved={saved} onToggle={onToggleSave} />
        </div>
      </div>

      <div style={{ padding: "12px 20px 28px" }}>
        <SectionLabel style={{ marginBottom: 10 }}>The claim</SectionLabel>
        <h1
          style={{
            fontFamily: SERIF,
            fontSize: 22,
            fontWeight: 600,
            color: COLORS.dark,
            lineHeight: 1.35,
            margin: "0 0 16px",
          }}
        >
          "{topic.claim}"
        </h1>
        <ListenButton topic={topic} />
        {aiOn && <RewriteTools key={topic.id} target={{ claim: topic.id }} />}
        {topic.checkedBy === "ai_checker" && (
          <div
            role="note"
            style={{ display: "flex", alignItems: "flex-start", gap: 8, background: COLORS.infoBg, border: `1px solid ${COLORS.infoLine}`, borderRadius: 10, padding: "10px 14px", marginBottom: 16 }}
          >
            <Bot size={16} color={COLORS.infoText} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span style={{ fontFamily: SANS, fontSize: 13, color: COLORS.infoText, lineHeight: 1.5 }}>
              <strong>Summarized by AI</strong> from the sources listed below. A second AI checked every sentence against those sources. No person reviewed it, so tap Report if anything looks wrong.
            </span>
          </div>
        )}

        <div
          style={{
            background: COLORS.white,
            border: `1.5px solid ${colors.line}`,
            borderRadius: 12,
            padding: "14px 16px",
            marginBottom: 16,
          }}
        >
          <EvidenceMeter level={topic.verdict} />
          <button
            onClick={onOpenHowWeRate}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              marginTop: 4,
              padding: 0,
              minHeight: 44,
              background: "none",
              border: "none",
              cursor: "pointer",
              fontFamily: SANS,
              fontSize: 12.5,
              fontWeight: 600,
              color: COLORS.teal,
            }}
          >
            What does this rating mean? <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>

        {topic.caution && (
          <div
            role="note"
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              background: COLORS.warnBg,
              border: `1px solid ${COLORS.warnLine}`,
              borderRadius: 10,
              padding: "12px 14px",
              marginBottom: 22,
            }}
          >
            <AlertTriangle size={16} color={COLORS.rust} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span style={{ fontFamily: SANS, fontSize: 13, color: COLORS.warnText, lineHeight: 1.5 }}>
              <span className="sr-only">Safety warning: </span>
              {topic.caution}
            </span>
          </div>
        )}

        <h2 className="section-heading">What the evidence says</h2>
        <p style={{ fontFamily: SANS, fontSize: 15, lineHeight: 1.65, color: COLORS.body, margin: "0 0 26px" }}>
          {topic.explanation}
        </p>

        {(topic.limitations || topic.wouldChange) && (
          <div
            style={{
              background: COLORS.white,
              border: `1px solid ${COLORS.border}`,
              borderRadius: 12,
              padding: "14px 16px",
              margin: "0 0 26px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            {topic.limitations && (
              <div>
                <h2 className="section-heading" style={{ color: colors.text, marginBottom: 5 }}>
                  Limitations
                </h2>
                <div style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
                  {topic.limitations}
                </div>
              </div>
            )}
            {topic.wouldChange && (
              <div>
                <h2 className="section-heading" style={{ color: colors.text, marginBottom: 5 }}>
                  What would change this conclusion
                </h2>
                <div style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
                  {topic.wouldChange}
                </div>
              </div>
            )}
          </div>
        )}

        <ClaimResearch topic={topic} saved={saved} onToggleSave={onToggleSave} />

        <h2 className="section-heading" style={{ marginBottom: 10 }}>
          Sources
        </h2>
        {topic.sources.map((s, i) => (
          <a
            key={i}
            href={s.url || "#"}
            target="_blank"
            rel="noreferrer"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 10,
              textDecoration: "none",
              background: COLORS.white,
              border: `1px solid ${COLORS.border}`,
              borderRadius: 12,
              padding: "13px 15px",
              marginBottom: 10,
            }}
          >
            <div>
              <div style={{ fontFamily: SANS, fontSize: 13.5, fontWeight: 600, color: COLORS.dark, marginBottom: 3 }}>
                {s.title}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 12, color: COLORS.muted }}>
                {[s.type, s.publisher, s.year].filter(Boolean).join(" · ")}
              </div>
            </div>
            <ExternalLink size={15} color={COLORS.muted} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span className="sr-only">(opens in a new window)</span>
          </a>
        ))}

        <p style={{ fontFamily: SANS, fontSize: 12.5, lineHeight: 1.5, color: COLORS.muted, margin: "14px 0 0" }}>
          {reviewLabel(topic)}
          {topic.reviewedOn ? ` · Last reviewed ${formatDate(topic.reviewedOn)}` : ""}
        </p>
        {topic.sources.some((s) => s.pmid) && (
          <p style={{ fontFamily: SANS, fontSize: 12, color: COLORS.muted, margin: "6px 0 0" }}>
            Study details from PubMed, courtesy of the U.S. National Library of Medicine.
          </p>
        )}
        <ReportButton claimId={topic.id} />
        <RelatedClaims topic={topic} topics={topics} onOpenTopic={onOpenTopic} />
        <Disclaimer />
      </div>
    </div>
  );
}

// Other reviewed claims that share words with this one. Worked out on the device, no AI, free.
function RelatedClaims({ topic, topics, onOpenTopic }) {
  if (!onOpenTopic) return null;
  const related = relatedClaims(topics, `${topic.claim} ${(topic.aliases || []).join(" ")}`, topic.id, 3);
  if (!related.length) return null;
  return (
    <section aria-labelledby="related-title" style={{ marginTop: 22 }}>
      <h2 id="related-title" className="section-heading" style={{ marginBottom: 10 }}>Related claims</h2>
      {related.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)}
    </section>
  );
}
