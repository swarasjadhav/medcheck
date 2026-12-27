// Small pieces of UI shared by several screens.
import React, { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, ExternalLink, Share2 } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_THEMES } from "./evidence-levels.js";
import { claimUrl } from "./routes.js";

// Names for the colors in index.css, which change in dark mode. They are CSS variables, so an
// opacity can't be added to the end of one the way it can with a hex color: add a color to index.css instead.
export const COLORS = {
  bg: "var(--c-bg)",
  dark: "var(--c-text)", // main text; light in dark mode
  teal: "var(--c-teal)",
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

// For parts that are dark in both light and dark mode, like the Feed.
export const CREAM = "#FAF8F4";
export const INK = "#1A2E35";

// Each rating's colors on the app's own background: bars, small text, tinted background, thin border.
export const LEVEL_COLORS = Object.fromEntries(
  Object.keys(EVIDENCE_LEVELS).map((k) => [
    k,
    { color: `var(--lv-${k})`, text: `var(--lv-${k}-text)`, tint: `var(--lv-${k}-tint)`, line: `var(--lv-${k}-line)` },
  ])
);

export const SERIF = "'Source Serif 4', Georgia, serif";
export const SANS = "Inter, sans-serif";

// App icon: a magnifying glass with a check mark inside (check the evidence),
// plus a small medical plus. Same artwork as public/icon.svg.
export function Logo({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="mc-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2D7D6E" />
          <stop offset="1" stopColor="#1F5E52" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill="url(#mc-bg)" />
      <circle cx="232" cy="236" r="108" fill="none" stroke="#FAF8F4" strokeWidth="36" />
      <line x1="312" y1="316" x2="404" y2="408" stroke="#FAF8F4" strokeWidth="42" strokeLinecap="round" />
      <path d="M184 238 L222 276 L286 198" fill="none" stroke="#FAF8F4" strokeWidth="34" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M396 84 V148 M364 116 H428" fill="none" stroke="#8FC9BC" strokeWidth="24" strokeLinecap="round" />
    </svg>
  );
}

// The four-bar evidence meter. Screen readers hear "Evidence: Limited evidence, 3 of 4".
/** The plain verdict ("True", "False"...) for a rating, with one line on what it means. */
export function Verdict({ level }) {
  const info = EVIDENCE_LEVELS[level];
  if (!info) return null;
  return (
    <p style={{ margin: "0 0 8px", display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8 }}>
      <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 15, color: LEVEL_COLORS[level].text, background: LEVEL_COLORS[level].tint, border: `1px solid ${LEVEL_COLORS[level].color}`, borderRadius: 999, padding: "3px 12px" }}>
        Verdict: {info.verdict}
      </span>
      <span style={{ fontFamily: SANS, fontSize: 13, color: COLORS.muted }}>{info.verdictNote}</span>
    </p>
  );
}

export function EvidenceMeter({ level, size = "md", onDark = false }) {
  const info = EVIDENCE_LEVELS[level];
  const height = size === "sm" ? 14 : 20;
  return (
    <div
      role="img"
      aria-label={`Evidence: ${info.label}, ${info.value} of 4`}
      style={{ display: "flex", alignItems: "center", gap: 8 }}
    >
      <div style={{ display: "flex", gap: 3 }} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            style={{
              width: size === "sm" ? 5 : 7,
              height: height - i * (size === "sm" ? 2 : 3),
              alignSelf: "flex-end",
              borderRadius: 2,
              background: i < info.value ? (onDark ? LEVEL_THEMES[level].barOnDark : LEVEL_COLORS[level].color) : onDark ? "rgba(250,248,244,0.25)" : COLORS.border,
            }}
          />
        ))}
      </div>
      <span
        aria-hidden="true"
        style={{
          fontFamily: SANS,
          fontSize: size === "sm" ? 12 : 13,
          fontWeight: 600,
          color: onDark ? CREAM : LEVEL_COLORS[level].text,
        }}
      >
        {info.label}
      </span>
    </div>
  );
}

export function SectionLabel({ children, color = COLORS.muted, style }) {
  return (
    <div
      style={{
        fontFamily: SANS,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: 0.3,
        textTransform: "uppercase",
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
    <div style={{ marginBottom: 16 }}>
      <h1 style={{ fontFamily: SERIF, fontSize: 22, fontWeight: 600, color: COLORS.dark, margin: "0 0 4px" }}>
        {title}
      </h1>
      {subtitle && (
        <p style={{ fontFamily: SANS, fontSize: 13, color: COLORS.muted, margin: 0, lineHeight: 1.5 }}>{subtitle}</p>
      )}
    </div>
  );
}

// A claim in a list (Fact Check results, Saved, quiz review). Tinted by its rating.
export function ClaimRow({ topic, onOpen, trailing }) {
  const colors = LEVEL_COLORS[topic.verdict] || LEVEL_COLORS.unclear;
  return (
    <div style={{ display: "flex", alignItems: "stretch", gap: 8, marginBottom: 10 }}>
      <button
        onClick={() => onOpen(topic)}
        style={{
          flex: 1,
          display: "block",
          textAlign: "left",
          background: colors.tint,
          border: `1px solid ${colors.line}`,
          borderLeft: `5px solid ${colors.color}`,
          borderRadius: 14,
          padding: "14px 16px",
          minHeight: 44,
          cursor: "pointer",
          boxShadow: "0 1px 2px rgba(26,46,53,0.06)",
        }}
      >
        <span
          style={{
            display: "block",
            fontFamily: SERIF,
            fontSize: 15.5,
            fontWeight: 600,
            color: COLORS.dark,
            marginBottom: 8,
            lineHeight: 1.35,
          }}
        >
          {topic.claim}
        </span>
        <EvidenceMeter level={topic.verdict} size="sm" />
      </button>
      {trailing}
    </div>
  );
}

// One article behind a rating: its title, what kind of study it is, and a link to read it.
export function SourceLink({ source }) {
  return (
    <a
      href={source.url || "#"}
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
          {source.title}
        </div>
        <div style={{ fontFamily: SANS, fontSize: 12, color: COLORS.muted }}>
          {[source.type, source.publisher, source.year].filter(Boolean).join(" · ")}
        </div>
      </div>
      <ExternalLink size={15} color={COLORS.muted} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <span className="sr-only">(opens in a new window)</span>
    </a>
  );
}

export const pillButton = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  borderRadius: 999,
  padding: "10px 18px",
  fontFamily: SANS,
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
};

export const primaryButton = { ...pillButton, background: COLORS.dark, color: COLORS.bg, border: "none" };
/** The one main action on a screen: full width, large and bold. */
export const bigActionButton = {
  ...pillButton,
  width: "100%",
  gap: 10,
  padding: "16px 20px",
  fontSize: 17,
  fontWeight: 800,
  background: COLORS.teal,
  color: COLORS.white,
  border: "none",
  borderRadius: 14,
  boxShadow: "0 4px 14px rgba(37, 107, 94, 0.35)",
};
export const secondaryButton = {
  ...pillButton,
  background: COLORS.white,
  color: COLORS.dark,
  border: `1.5px solid ${COLORS.border}`,
};

// Bookmark button. `onDark` is for the dark feed cards.
export function SaveButton({ topic, saved, onToggle, onDark = false, compact = false }) {
  const Icon = saved ? BookmarkCheck : Bookmark;
  const color = onDark ? CREAM : COLORS.dark;
  return (
    <button
      onClick={() => onToggle(topic.id)}
      aria-pressed={saved}
      aria-label={saved ? `Saved: ${topic.claim}. Tap to remove.` : `Save: ${topic.claim}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        background: saved ? (onDark ? "rgba(250,248,244,0.14)" : COLORS.selected) : "none",
        border: `1px solid ${onDark ? "rgba(250,248,244,0.4)" : COLORS.border}`,
        borderRadius: 999,
        cursor: "pointer",
        color,
        fontFamily: SANS,
        fontSize: 13,
        fontWeight: 600,
        padding: compact ? "8px" : "6px 14px",
        minHeight: 44,
        minWidth: 44,
        justifyContent: "center",
      }}
    >
      <Icon size={15} aria-hidden="true" />
      {!compact && (saved ? "Saved" : "Save")}
    </button>
  );
}

// Shares the claim's link: opens the phone's share sheet when there is one,
// otherwise copies the link and says so.
export function ShareButton({ topic }) {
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

  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span role="status" aria-live="polite" style={{ fontFamily: SANS, fontSize: 12, color: COLORS.teal }}>
        {status}
      </span>
      <button
        onClick={share}
        aria-label={`Share the evidence for: ${topic.claim}`}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          background: "none",
          border: `1px solid ${COLORS.border}`,
          borderRadius: 999,
          cursor: "pointer",
          color: COLORS.dark,
          fontFamily: SANS,
          fontSize: 13,
          fontWeight: 600,
          padding: "6px 14px",
          minHeight: 44,
        }}
      >
        <Share2 size={15} aria-hidden="true" />
        Share
      </button>
    </span>
  );
}

export function Disclaimer() {
  return (
    <p style={{ fontFamily: SANS, fontSize: 12, lineHeight: 1.5, color: COLORS.muted, margin: "18px 0 0" }}>
      For education only. MedCheck is not medical advice. Talk to a doctor or pharmacist about your own health.
    </p>
  );
}
