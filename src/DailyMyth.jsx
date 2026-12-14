// Today's myth: one true-or-false question a day from approved claims, with a streak.
// No AI and no network: it's picked on the device from the claims already loaded.
import React, { useState } from "react";
import { Flame, Check, X } from "lucide-react";
import { dailyMyth, loadMythState, recordMyth, saveMythState } from "./lib/daily-myth.js";
import { COLORS, SANS, SERIF } from "./ui.jsx";

export default function DailyMyth({ topics, onOpenTopic }) {
  const today = dailyMyth(topics);
  const [state, setState] = useState(loadMythState);
  if (!today) return null;
  const answered = state.lastDay === today.day;
  const correct = answered ? state.lastCorrect : null;

  const pick = (value) => {
    const next = recordMyth(state, today.day, value, value === today.answer);
    saveMythState(next);
    setState(next);
  };

  const choice = (value, label, Icon) => (
    <button
      onClick={() => pick(value)}
      disabled={answered}
      aria-pressed={answered ? state.lastPick === value : undefined}
      style={{
        flex: 1, minHeight: 48, borderRadius: 999, cursor: answered ? "default" : "pointer",
        border: "1.5px solid rgba(250,248,244,0.7)", fontFamily: SANS, fontSize: 15, fontWeight: 700,
        background: answered && state.lastPick === value ? COLORS.bg : "transparent",
        color: answered && state.lastPick === value ? COLORS.dark : COLORS.bg,
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
      }}
    >
      <Icon size={16} aria-hidden="true" /> {label}
    </button>
  );

  return (
    <section
      aria-labelledby="myth-title"
      style={{ background: "linear-gradient(160deg, #1F5E52 0%, #1A2E35 100%)", color: COLORS.bg, borderRadius: 18, padding: "18px 18px 16px", marginBottom: 22 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h2 id="myth-title" style={{ fontFamily: SANS, fontSize: 12, fontWeight: 700, letterSpacing: 0.3, textTransform: "uppercase", color: "#8FC9BC", margin: 0 }}>
          Today's myth check
        </h2>
        {state.streak > 0 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: SANS, fontSize: 13, fontWeight: 700 }}>
            <Flame size={15} aria-hidden="true" color="#EE9268" /> {state.streak} day{state.streak === 1 ? "" : "s"} in a row
          </span>
        )}
      </div>
      <p style={{ fontFamily: SERIF, fontSize: 19, lineHeight: 1.35, margin: "0 0 14px" }}>
        True or false: "{today.topic.claim}"
      </p>
      <div style={{ display: "flex", gap: 10 }}>
        {choice(true, "True", Check)}
        {choice(false, "False", X)}
      </div>
      <div aria-live="polite">
        {answered && (
          <div style={{ marginTop: 12, fontFamily: SANS, fontSize: 14, lineHeight: 1.5 }}>
            <p style={{ margin: "0 0 6px" }}>
              <strong>{correct ? "Right!" : "Not quite."}</strong>{" "}
              {today.answer ? "The evidence strongly supports it." : "Good studies show it's false."} {today.topic.short}
            </p>
            <button
              onClick={() => onOpenTopic(today.topic)}
              style={{ background: "none", border: "none", padding: 0, minHeight: 44, color: "#8FC9BC", fontFamily: SANS, fontSize: 14, fontWeight: 700, cursor: "pointer" }}
            >
              See the evidence
            </button>
            <p style={{ margin: 0, fontSize: 12, color: "#B8CFCA" }}>A new myth comes tomorrow.</p>
          </div>
        )}
      </div>
    </section>
  );
}
