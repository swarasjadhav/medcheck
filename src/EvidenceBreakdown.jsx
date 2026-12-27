// The sources on a claim page, sorted by what each one found, and the page's public list of changes.
import React from "react";
import { ExternalLink, History, Clock } from "lucide-react";
import { COLORS, SANS } from "./ui.jsx";
import { FINDINGS, FINDING_ORDER, breakdown, describeCorrection, formatDate, isDueForReview } from "./lib/evidence-breakdown.js";

const FINDING_STYLE = {
  supports: { color: "#256B5E", bg: "#E6F3EF" },
  against: { color: "#9E4417", bg: "#FBEAE1" },
  mixed: { color: "#6F675C", bg: "#F2EFEA" },
};

function FindingTag({ finding }) {
  const f = FINDINGS[finding];
  if (!f) return null;
  const st = FINDING_STYLE[finding];
  return (
    <span style={{ display: "inline-block", marginTop: 6, fontSize: 11.5, fontWeight: 600, color: st.color, background: st.bg, borderRadius: 999, padding: "2px 8px" }}>
      {f.label}
    </span>
  );
}

function SourceCard({ s }) {
  return (
    <a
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
        <div style={{ fontFamily: SANS, fontSize: 13.5, fontWeight: 600, color: COLORS.dark, marginBottom: 3 }}>{s.title}</div>
        <div style={{ fontFamily: SANS, fontSize: 12, color: COLORS.muted }}>{[s.type, s.publisher, s.year].filter(Boolean).join(" · ")}</div>
        <FindingTag finding={s.finding} />
      </div>
      <ExternalLink size={15} color={COLORS.muted} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <span className="sr-only">(opens in a new window)</span>
    </a>
  );
}

const noteText = { fontFamily: SANS, fontSize: 13, lineHeight: 1.5, color: COLORS.body, margin: "0 0 12px" };

/** Sources, grouped by what they found once anyone has sorted them; otherwise one plain list. */
export function SourcesSection({ sources = [] }) {
  const b = breakdown(sources);
  return (
    <section aria-labelledby="sources-title">
      <h2 id="sources-title" className="section-heading" style={{ marginBottom: 6 }}>
        Sources
      </h2>
      {b.summary && <p style={{ ...noteText, color: COLORS.muted }}>{b.summary}</p>}
      {b.note && <p style={noteText}>{b.note}</p>}
      {b.hasConflict && (
        <p style={noteText}>
          These sources don't all agree. The rating weighs how strong each study is, not just how many point each way.
        </p>
      )}
      {b.tagged === 0
        ? sources.map((s, i) => <SourceCard key={i} s={s} />)
        : (
          <>
            {FINDING_ORDER.filter((f) => b.groups[f].length).map((f) => (
              <div key={f}>
                <h3 style={{ fontFamily: SANS, fontSize: 13, fontWeight: 600, color: FINDING_STYLE[f].color, margin: "10px 0 8px" }}>
                  {FINDINGS[f].label}
                </h3>
                {b.groups[f].map((s, i) => <SourceCard key={i} s={s} />)}
              </div>
            ))}
            {b.untagged.length > 0 && (
              <div>
                <h3 style={{ fontFamily: SANS, fontSize: 13, fontWeight: 600, color: COLORS.muted, margin: "10px 0 8px" }}>Other sources</h3>
                {b.untagged.map((s, i) => <SourceCard key={i} s={s} />)}
              </div>
            )}
          </>
        )}
    </section>
  );
}

/** "What changed": every correction to this page, newest first. Nothing shows if there are none. */
export function CorrectionsNote({ corrections = [] }) {
  if (!corrections.length) return null;
  return (
    <section
      aria-labelledby="changes-title"
      style={{ background: "#EEF3F7", border: "1px solid #B9CCDA", borderRadius: 10, padding: "10px 14px", marginBottom: 16 }}
    >
      <h2 id="changes-title" style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: SANS, fontSize: 13, fontWeight: 700, color: "#1F3D52", margin: "0 0 6px" }}>
        <History size={14} aria-hidden="true" /> What changed on this page
      </h2>
      <ul style={{ margin: 0, paddingLeft: 18, fontFamily: SANS, fontSize: 13, lineHeight: 1.5, color: "#1F3D52" }}>
        {corrections.map((c, i) => (
          <li key={i} style={{ marginBottom: 4 }}>
            <strong>{formatDate(c.changedOn)}:</strong> {describeCorrection(c)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Shown when a claim's last full review is over a year old. */
export function DueForReview({ reviewedOn }) {
  if (!isDueForReview(reviewedOn)) return null;
  return (
    <p role="note" style={{ display: "flex", alignItems: "flex-start", gap: 6, fontFamily: SANS, fontSize: 12.5, lineHeight: 1.5, color: COLORS.body, margin: "8px 0 0" }}>
      <Clock size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      Our last full review of this claim was over a year ago, so it's on our list to check again. Newer research may
      not be included yet.
    </p>
  );
}
