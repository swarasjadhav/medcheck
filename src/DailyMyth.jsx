// Today's myth: one "Myth or fact?" question a day from approved claims, with a streak.
// No AI and no network: it's picked on the device from the claims already loaded.
import React, { useState } from "react";
import { ArrowRight, Check, CircleHelp, Flame, Lightbulb, X } from "lucide-react";
import { recordActivity } from "./lib/activity.js";
import { dailyMyth, loadMythState, recordMyth, saveMythState } from "./lib/daily-myth.js";

/** True once today's question has been answered on this device. */
export const mythAnsweredToday = (topics) => dailyMyth(topics)?.day === loadMythState().lastDay;

export default function DailyMyth({ topics, onOpenTopic }) {
  const today = dailyMyth(topics);
  const [state, setState] = useState(loadMythState);
  if (!today) return null;
  const answered = state.lastDay === today.day;

  const pick = (value) => {
    const next = recordMyth(state, today.day, value, value === today.answer);
    saveMythState(next);
    setState(next);
    recordActivity("quiz", { claimId: today.topic.id, correct: value === today.answer, unsure: value === null });
  };

  const choice = (value, label, Icon) => {
    const right = answered && value === today.answer;
    return (
      <button type="button" onClick={() => pick(value)} disabled={answered} aria-pressed={answered ? state.lastPick === value : undefined} className={`pick${right ? " right" : answered ? " dim" : ""}`}>
        <Icon size={17} strokeWidth={2.4} aria-hidden="true" /> {label}
      </button>
    );
  };

  return (
    <section aria-labelledby="myth-title" className="deep myth">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h2 id="myth-title"><Lightbulb size={16} aria-hidden="true" /> Today's myth check</h2>
        {state.streak > 0 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 600 }}>
            <Flame size={15} aria-hidden="true" color="var(--c-mint)" /> {state.streak} day{state.streak === 1 ? "" : "s"} in a row
          </span>
        )}
      </div>
      <p className="myth-claim">Myth or fact? {today.topic.claim}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {choice(false, "Myth", X)}
        {choice(true, "Fact", Check)}
        {choice(null, "Not sure", CircleHelp)}
      </div>
      <div aria-live="polite">
        {answered && (
          <div className="appear" style={{ marginTop: 14, fontSize: 14.5, lineHeight: 1.55 }}>
            <p style={{ margin: "0 0 4px" }}>
              <strong>{state.lastCorrect ? "Right!" : state.lastPick === null ? `It's a ${today.answer ? "fact" : "myth"}.` : "Not quite."}</strong>{" "}
              {today.answer ? "The evidence strongly supports it." : "Good studies show it's false."} {today.topic.short}
            </p>
            <button type="button" onClick={() => onOpenTopic(today.topic)} className="text-button">See the evidence <ArrowRight size={15} aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </section>
  );
}
