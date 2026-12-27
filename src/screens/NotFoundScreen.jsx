// Shown for a web address MedCheck doesn't have, and for a claim that isn't published.
import React from "react";
import { COLORS, SANS, SERIF, secondaryButton } from "../ui.jsx";

export default function NotFoundScreen({ title = "We couldn't find that page", text = "The link may be mistyped, or the page may have moved.", onHome }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, fontFamily: SANS, color: COLORS.body, fontSize: 14, lineHeight: 1.6, padding: 24, textAlign: "center", background: COLORS.bg }}>
      <h1 style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: COLORS.dark, margin: 0 }}>{title}</h1>
      <p style={{ margin: 0, maxWidth: 420 }}>{text}</p>
      <button onClick={onHome} style={{ ...secondaryButton, borderColor: COLORS.teal, color: COLORS.teal }}>Go to the feed</button>
    </div>
  );
}
