// The wave graphic behind the Check page's title: many separate lines that settle into one signal,
// the way many studies add up to an answer. Decoration only, drawn in code.
import React from "react";

const LINES = 17;

function line(i) {
  const lane = (i - (LINES - 1) / 2) / ((LINES - 1) / 2); // -1 to 1
  const points = [];
  for (let x = 0; x <= 360; x += 6) {
    const t = x / 360;
    const spread = 14 + 46 * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 2;
    const swell = 34 * t * Math.sin(t * 5.4 + lane * 0.9 + 0.6);
    points.push(`${x} ${(96 + lane * spread * (1 - 0.55 * t) - swell - 26 * t).toFixed(1)}`);
  }
  return `M${points.join("L")}`;
}

const PATHS = Array.from({ length: LINES }, (_, i) => line(i));

export default function Waves() {
  return (
    <svg className="waves" viewBox="0 0 360 180" aria-hidden="true" focusable="false">
      {PATHS.map((d, i) => (
        <path key={i} d={d} className={i % 3 === 1 ? "signal" : undefined} />
      ))}
    </svg>
  );
}
