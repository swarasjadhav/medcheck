// Small pieces of UI shared by several screens.
import React, { useEffect, useRef, useState } from "react";
import { BadgeCheck, Bookmark, BookmarkCheck, ChevronLeft, CircleCheck, CircleHelp, CircleX, Contrast, ExternalLink, Hourglass, Share2 } from "lucide-react";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { provenance } from "./lib/provenance.js";
import { claimUrl } from "./routes.js";

// Names for the colors in index.css, which change in dark mode. They are CSS variables, so an
// opacity can't be added to the end of one the way it can with a hex color: add a color to index.css instead.
export const COLORS = {
  bg: "var(--c-bg)",
  dark: "var(--c-text)", // main text; light in dark mode
  primary: "var(--c-primary)", // buttons, links and anything you can tap
  teal: "var(--c-primary)", // the same color under its old name, still used by several screens
  signal: "var(--c-signal)", // scientific graphics and accents
  rust: "var(--c-rust)",
  border: "var(--c-border)",
  muted: "var(--c-muted)",
  body: "var(--c-body)",
  white: "var(--c-card)", // cards and boxes; dark in dark mode
  selected: "var(--c-selected)",
  chip: "var(--c-chip)",
  bubble: "var(--c-bubble)",
  goodBg: "var(--c-good-bg)",
  tipBg: "var(--c-tip-bg)",
  rewriteBg: "var(--c-rewrite-bg)",
  rewriteLine: "var(--c-rewrite-line)",
  warnBg: "var(--c-warn-bg)",
  warnLine: "var(--c-warn-line)",
  warnText: "var(--c-warn-text)",
  infoBg: "var(--c-info-bg)",
  infoLine: "var(--c-info-line)",
  infoText: "var(--c-info-text)",
};

// Each rating's colors on the app's own background: bars, small text, tinted background, thin border.
export const LEVEL_COLORS = Object.fromEntries(
  Object.keys(EVIDENCE_LEVELS).map((k) => [
    k,
    { color: `var(--lv-${k})`, text: `var(--lv-${k}-text)`, tint: `var(--lv-${k}-tint)`, line: `var(--lv-${k}-line)` },
  ])
);

export const SANS = "Inter, system-ui, sans-serif";
// Headings used to have their own serif font. The name stays so every screen's headings follow this line.
export const SERIF = SANS;

// App icon: a magnifying glass with a check mark inside (check the evidence),
// plus a small medical plus. Same artwork as public/icon.svg.
export function Logo({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <rect width="512" height="512" rx="112" fill="#0B5F48" />
      <circle cx="232" cy="236" r="108" fill="none" stroke="#F2FAF6" strokeWidth="36" />
      <line x1="312" y1="316" x2="404" y2="408" stroke="#F2FAF6" strokeWidth="42" strokeLinecap="round" />
      <path d="M184 238 L222 276 L286 198" fill="none" stroke="#F2FAF6" strokeWidth="34" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M396 84 V148 M364 116 H428" fill="none" stroke="#8FE7C4" strokeWidth="24" strokeLinecap="round" />
    </svg>
  );
}

// Each rating's icon. The shape says it too, for people who can't tell the colors apart.
const LEVEL_ICONS = { strong: CircleCheck, limited: Contrast, unclear: CircleHelp, contradicts: CircleX };
export function LevelIcon({ level, size = 16 }) {
  const Icon = LEVEL_ICONS[level];
  return Icon ? <Icon size={size} strokeWidth={2.2} aria-hidden="true" /> : null;
}

// Where the evidence stands, as a position on a four-step scale that runs from "Contradicts claim"
// to "Strong evidence". Only the claim's own step is filled, so strong evidence against a claim
// doesn't look like a nearly empty bar.
export function LevelSteps({ level }) {
  return <span className="steps" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={n === EVIDENCE_LEVELS[level].value ? "on" : undefined} />)}</span>;
}

/** A rating as a small badge. Screen readers hear "Evidence rating: Limited evidence". */
export function RatingBadge({ level }) {
  const info = EVIDENCE_LEVELS[level];
  if (!info) return null;
  return (
    <span className={`rating level-${level}`}>
      <LevelIcon level={level} /><span className="sr-only">Evidence rating: </span>{info.label}
    </span>
  );
}

/** A rating with its place on the scale, for the middle of a page. */
export function EvidenceMeter({ level }) {
  return (
    <span className={`level-${level}`} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "6px 12px" }}>
      <RatingBadge level={level} /><LevelSteps level={level} />
    </span>
  );
}

/** A rating and one line on what it means, for Ask and AI answers. */
export function Verdict({ level }) {
  const info = EVIDENCE_LEVELS[level];
  if (!info) return null;
  return (
    <div style={{ margin: "0 0 10px" }}>
      <EvidenceMeter level={level} />
      <div style={{ marginTop: 6, fontSize: 13.5, color: COLORS.muted }}>{info.verdictNote}</div>
    </div>
  );
}

/** Who stands behind a claim's words: the team, an AI draft the team checked, or an AI alone. */
export function ReviewedBy({ topic, short = false }) {
  const by = provenance(topic);
  if (by.kind === "ai") return <span className="ai-tag"><Hourglass size={13} aria-hidden="true" /> {short ? by.short : by.label}</span>;
  return <span className="tag team"><BadgeCheck size={15} aria-hidden="true" /> {short ? by.short : by.label}</span>;
}

export function SectionLabel({ children, color = COLORS.muted, style }) {
  return (
    <div
      style={{
        fontFamily: SANS,
        fontSize: 13.5,
        fontWeight: 600,
        color,
        marginBottom: 8,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function ScreenTitle({ title, subtitle }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}

export function BackButton({ onClick }) {
  return <button type="button" className="back-button" onClick={onClick}><ChevronLeft size={18} aria-hidden="true" /> Back</button>;
}

/** What a page shows when there's nothing in it yet: an icon, a line on why, and what to do next. */
export function EmptyState({ icon: Icon, title, children, action, as: Heading = "h2" }) {
  return (
    <div className="card empty-state">
      <span className="empty-icon"><Icon size={26} strokeWidth={1.8} aria-hidden="true" /></span>
      <Heading>{title}</Heading>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Gray shapes where text is about to appear. `label` is what screen readers hear. */
export function Skeleton({ rows = 3, label }) {
  return (
    <div role="status" className="card" style={{ padding: 16, display: "grid", gap: 20 }}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true">
          <span className="skeleton" style={{ height: 15, width: `${88 - (i % 3) * 14}%` }} />
          <span className="skeleton" style={{ height: 11, width: "38%", marginTop: 9 }} />
        </div>
      ))}
    </div>
  );
}

const sourceCount = (topic) => {
  const n = topic.sources?.length || 0;
  return n ? `${n} ${n === 1 ? "source" : "sources"}` : "";
};

// A claim as a card: its rating across the top, the claim, the short answer, then who checked it.
// The whole card opens the claim.
export function ClaimCard({ topic, onOpen, saved, onToggleSave }) {
  const label = EVIDENCE_LEVELS[topic.verdict].label;
  return (
    <article className="claim-card">
      <div className={`rating-band level-${topic.verdict}`}>
        <span><LevelIcon level={topic.verdict} size={17} /><span className="sr-only">Evidence rating: </span>{label}</span>
        <LevelSteps level={topic.verdict} />
      </div>
      <div className="card-body">
        <h3><button type="button" onClick={() => onOpen(topic)}>{topic.claim}</button></h3>
        <p>{topic.short}</p>
      </div>
      <footer>
        <span className="meta"><ReviewedBy topic={topic} short /><span>{sourceCount(topic)}</span></span>
        <SaveButton topic={topic} saved={saved} onToggle={onToggleSave} compact />
      </footer>
    </article>
  );
}

// A claim in a compact list (search results, related claims, quiz review). `note` is a small line of detail, like a date.
export function ClaimRow({ topic, onOpen, trailing, note }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
      <button onClick={() => onOpen(topic)} className="claim-row">
        <span style={{ display: "block", fontSize: 15.5, fontWeight: 600, letterSpacing: -0.2, marginBottom: 10, lineHeight: 1.35 }}>
          {topic.claim}
        </span>
        <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px 12px" }}>
          <RatingBadge level={topic.verdict} />
          {provenance(topic).kind === "ai" && <span className="meta">Under review</span>}
          {note && <span className="meta">{note}</span>}
        </span>
      </button>
      {trailing}
    </div>
  );
}

/** The studies and pages behind a rating, numbered. Goes inside a list with the class "reference-list". */
export function Reference({ source, number, authors = null, note = null, id, children }) {
  return (
    <li id={id}>
      <a href={source.url || "#"} target="_blank" rel="noreferrer" className="reference">
        <span className="number" aria-hidden="true">{number}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, lineHeight: 1.45 }}>{source.title}</span>
          {authors && <span className="meta" style={{ display: "block" }}>{authors}</span>}
          <span className="meta">{[source.type, source.publisher, source.published || source.year].filter(Boolean).join(" · ")}</span>
          {note}
        </span>
        <ExternalLink size={15} color={COLORS.muted} style={{ flexShrink: 0, marginTop: 4 }} aria-hidden="true" />
        <span className="sr-only">(opens in a new window)</span>
      </a>
      {children}
    </li>
  );
}

export const pillButton = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  borderRadius: 12,
  padding: "10px 16px",
  minHeight: 44,
  fontFamily: SANS,
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
};

export const primaryButton = { ...pillButton, background: COLORS.primary, color: COLORS.white, border: "none" };
/** The one main action on a screen: full width, large and bold. */
export const bigActionButton = { ...primaryButton, width: "100%", gap: 10, padding: "16px 20px", fontSize: 16, fontWeight: 700 };
export const secondaryButton = {
  ...pillButton,
  background: COLORS.white,
  color: COLORS.dark,
  border: `1px solid ${COLORS.border}`,
};

// Bookmark button. `rail`: a round icon with its name under it, on a Feed card.
export function SaveButton({ topic, saved, onToggle, compact = false, rail = false }) {
  const Icon = saved && !compact ? BookmarkCheck : Bookmark;
  return (
    <button
      type="button"
      onClick={() => onToggle(topic.id)}
      aria-pressed={saved}
      aria-label={saved ? `Saved: ${topic.claim}. Tap to remove.` : `Save: ${topic.claim}`}
      className={rail ? "rail-button" : compact ? "icon-button" : undefined}
      style={compact || rail ? undefined : { ...secondaryButton, padding: "0 14px", ...(saved && { background: COLORS.selected, color: COLORS.primary }) }}
    >
      {rail ? <span><Icon size={20} aria-hidden="true" /></span> : <Icon size={compact ? 19 : 16} aria-hidden="true" />}
      {!compact && (saved ? "Saved" : "Save")}
    </button>
  );
}

// Shares the claim's link: opens the phone's share sheet when there is one,
// otherwise copies the link and says so.
export function ShareButton({ topic, rail = false }) {
  const [status, setStatus] = useState("");
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const flash = (message) => {
    setStatus(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(""), 3000);
  };

  const share = async () => {
    const url = claimUrl(topic.id);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `"${topic.claim}" · MedCheck`,
          text: `${EVIDENCE_LEVELS[topic.verdict].label}: ${topic.short}`,
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      flash("Link copied");
    } catch (err) {
      if (err && err.name === "AbortError") return; // they closed the share sheet
      flash("Couldn't copy the link");
    }
  };

  if (rail) {
    return (
      <button type="button" onClick={share} aria-label={`Share the evidence for: ${topic.claim}`} className="rail-button">
        <span><Share2 size={20} aria-hidden="true" /></span>
        <span role="status">{status || "Share"}</span>
      </button>
    );
  }
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span role="status" aria-live="polite" style={{ fontFamily: SANS, fontSize: 12, color: COLORS.teal }}>
        {status}
      </span>
      <button
        onClick={share}
        aria-label={`Share the evidence for: ${topic.claim}`}
        style={{ ...secondaryButton, padding: "0 14px" }}
      >
        <Share2 size={16} aria-hidden="true" />
        Share
      </button>
    </span>
  );
}

export function Disclaimer() {
  return (
    <p style={{ fontFamily: SANS, fontSize: 12.5, lineHeight: 1.5, color: COLORS.muted, margin: "24px 0 0" }}>
      For education only. MedCheck is not medical advice. Talk to a doctor or pharmacist about your own health.
    </p>
  );
}
