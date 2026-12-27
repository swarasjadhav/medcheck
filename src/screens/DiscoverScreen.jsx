// Discover: one claim per screen, swipe up for the next.
import React from "react";
import { AlertTriangle, ArrowRight, ChevronDown } from "lucide-react";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import { COLORS, SANS, EvidenceMeter, SaveButton, primaryButton } from "../ui.jsx";

function DiscoverCard({ topic, onOpen, saved, onToggleSave, index, total }) {
  const info = EVIDENCE_LEVELS[topic.verdict];
  const count = topic.sources?.length || 0;
  return (
    <article aria-label={`Claim ${index + 1} of ${total}`} className="feed-card">
      <div className="meta" style={{ display: "flex", justifyContent: "space-between", marginBottom: 18 }}>
        <span>Claim {index + 1} of {total}</span>
        {count > 0 && <span>{count} {count === 1 ? "source" : "sources"}</span>}
      </div>
      <h2>{topic.claim}</h2>
      <div style={{ marginBottom: 14 }}>
        <EvidenceMeter level={topic.verdict} />
      </div>
      <p style={{ fontFamily: SANS, fontSize: 17, fontWeight: 500, lineHeight: 1.5, color: COLORS.body, margin: "0 0 12px" }}>{topic.short}</p>
      <p className="card-detail">{topic.explanation}</p>
      {topic.caution && (
        <p style={{ display: "flex", gap: 8, margin: "0 0 20px", fontFamily: SANS, fontSize: 13.5, lineHeight: 1.5, color: COLORS.warnText }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{topic.caution}</span>
        </p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={() => onOpen(topic)} style={primaryButton} aria-label={`See the evidence: ${topic.claim} (${info.label})`}>
          See the evidence <ArrowRight size={16} aria-hidden="true" />
        </button>
        <SaveButton topic={topic} saved={saved} onToggle={onToggleSave} />
      </div>
      {index === 0 && total > 1 && (
        <div aria-hidden="true" className="meta" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 28 }}>
          <ChevronDown size={14} /> Scroll for the next claim
        </div>
      )}
    </article>
  );
}

export default function DiscoverScreen({ topics, onOpenTopic, isSaved, onToggleSave }) {
  return (
    <div className="feed-scroller discover">
      <h1 className="sr-only">Discover: health claims and how strong the evidence is</h1>
      {topics.map((t, i) => (
        <DiscoverCard key={t.id} topic={t} index={i} total={topics.length} onOpen={onOpenTopic} saved={isSaved(t.id)} onToggleSave={onToggleSave} />
      ))}
    </div>
  );
}
