// "Your progress": streak, totals, this week's chart and a 12-week grid of the days you checked claims.
// Reads only this device's activity (src/lib/activity.js).
import React, { useEffect, useState } from "react";
import { Flame } from "lucide-react";
import { heatmap, lastWeek, readActivity, streak, totals } from "./lib/activity.js";
import { SANS, SERIF } from "./ui.jsx";

const INK = "#F4EFE6";
const DIM = "rgba(244,239,230,0.6)";
const GOLD = "#E9C46A";
const MINT = "#6FC2AF";

function Stat({ label, value }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontFamily: SANS, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, color: DIM, textTransform: "uppercase" }}>{label}</div>
      <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 600, color: INK, lineHeight: 1.2 }}>{value}</div>
    </div>
  );
}

function WeekChart({ week }) {
  const max = Math.max(3, ...week.map((d) => d.read + d.quiz));
  return (
    <div className="progress-week" style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 96, padding: "0 2px" }}>
      {week.map((d, i) => {
        const readH = (d.read / max) * 76;
        const quizH = (d.quiz / max) * 76;
        const isToday = i === week.length - 1;
        return (
          <div key={d.day} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <div style={{ height: 76, width: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", borderRadius: 6, background: "rgba(244,239,230,0.06)", overflow: "hidden" }}>
              <div className="grow-bar" style={{ height: quizH, background: GOLD, animationDelay: `${i * 60}ms` }} />
              <div className="grow-bar" style={{ height: readH, background: MINT, animationDelay: `${i * 60}ms` }} />
            </div>
            <span style={{ fontFamily: SANS, fontSize: 10.5, fontWeight: isToday ? 800 : 500, color: isToday ? INK : DIM }}>{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function Heatmap({ weeks }) {
  const shade = (n) => (n === 0 ? "rgba(244,239,230,0.07)" : n < 2 ? "rgba(233,196,106,0.35)" : n < 5 ? "rgba(233,196,106,0.65)" : GOLD);
  return (
    <div style={{ display: "flex", gap: 3 }}>
      {weeks.map((col, w) => (
        <div key={w} style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1 }}>
          {col.map((cell, d) => (
            <div
              key={d}
              title={cell ? `${cell.day}: ${cell.count}` : undefined}
              style={{ aspectRatio: "1", borderRadius: 3, background: cell ? shade(cell.count) : "transparent" }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function ProgressCard() {
  // Re-read when the screen comes back into view, so it's up to date after reading a claim.
  const [activity, setActivity] = useState(readActivity);
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && setActivity(readActivity());
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const t = totals(activity);
  const days = streak(activity);
  const week = lastWeek(activity);
  const weekCount = week.reduce((n, d) => n + d.read + d.quiz, 0);

  return (
    <section
      aria-labelledby="progress-title"
      className="progress-card"
      style={{
        borderRadius: 20,
        padding: "18px 18px 16px",
        marginBottom: 20,
        color: INK,
        background: "radial-gradient(120% 90% at 100% 0%, rgba(233,196,106,0.16) 0%, rgba(233,196,106,0) 55%), linear-gradient(160deg, #1F3A40 0%, #142228 100%)",
        boxShadow: "0 12px 30px rgba(20,34,40,0.28)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <h2 id="progress-title" style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 600, margin: 0 }}>
          Your <em style={{ color: GOLD }}>progress</em>
        </h2>
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 999, background: days ? "rgba(233,196,106,0.18)" : "rgba(244,239,230,0.08)", fontFamily: SANS, fontSize: 12.5, fontWeight: 700, color: days ? GOLD : DIM }}
        >
          <Flame size={14} aria-hidden="true" />
          {days} day{days === 1 ? "" : "s"} in a row
        </span>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
        <Stat label="Claims read" value={t.uniqueClaims} />
        <Stat label="Quiz answers" value={t.quiz} />
        <Stat label="Quiz score" value={t.accuracy == null ? "None" : `${t.accuracy}%`} />
      </div>

      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={{ fontFamily: SANS, fontSize: 12, fontWeight: 700, color: INK }}>This week</span>
        <span style={{ fontFamily: SANS, fontSize: 11.5, color: DIM }}>
          <span style={{ color: MINT }}>●</span> read <span style={{ color: GOLD, marginLeft: 6 }}>●</span> quiz
        </span>
      </div>
      <div role="img" aria-label={`This week: ${weekCount} claims read or quiz answers.`}>
        <WeekChart week={week} />
      </div>

      <div style={{ fontFamily: SANS, fontSize: 12, fontWeight: 700, color: INK, margin: "16px 0 8px" }}>Last 12 weeks</div>
      <div role="img" aria-label="Grid of the days you checked claims in the last 12 weeks.">
        <Heatmap weeks={heatmap(activity)} />
      </div>

      {t.read + t.quiz === 0 && (
        <p style={{ fontFamily: SANS, fontSize: 12.5, color: DIM, margin: "12px 0 0", lineHeight: 1.5 }}>
          Open a claim or play the quiz to start your streak. Progress stays on this device.
        </p>
      )}
    </section>
  );
}
