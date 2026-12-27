// Today's myth: one true-or-false question a day from approved claims, with a streak.
// No AI and no network: it's picked on the device from the claims already loaded.
import React, { useState } from "react";
import { Flame, Check, X } from "lucide-react";
import { dailyMyth, loadMythState, recordMyth, saveMythState } from "./lib/daily-myth.js";
import { COLORS, SANS, secondaryButton } from "./ui.jsx";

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
      style={{ ...secondaryButton, flex: 1, minHeight: 48, fontSize: 15, ...(answered && state.lastPick === value && { background: COLORS.selected, borderColor: COLORS.primary }) }}
    >
      <Icon size={16} aria-hidden="true" /> {label}
    </button>
  );

  return (
    <section
      aria-labelledby="myth-title"
      style={{ background: COLORS.white, border: `1px solid ${COLORS.border}`, color: COLORS.dark, borderRadius: 14, padding: 18, marginBottom: 24 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h2 id="myth-title" style={{ fontFamily: SANS, fontSize: 13, fontWeight: 600, color: COLORS.muted, margin: 0 }}>
          Today's myth check
        </h2>
        {state.streak > 0 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: SANS, fontSize: 13, fontWeight: 700 }}>
            <Flame size={15} aria-hidden="true" color={COLORS.primary} /> {state.streak} day{state.streak === 1 ? "" : "s"} in a row
          </span>
        )}
      </div>
      <p style={{ fontFamily: SANS, fontSize: 18, fontWeight: 600, letterSpacing: -0.3, lineHeight: 1.35, margin: "0 0 14px" }}>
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
              className="text-button"
            >
              See the evidence
            </button>
            <p style={{ margin: 0, fontSize: 12, color: COLORS.muted }}>A new myth comes tomorrow.</p>
          </div>
        )}
      </div>
    </section>
  );
}
