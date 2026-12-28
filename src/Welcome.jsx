// The welcome tour: shown the first time MedCheck opens on a device (web and phone apps),
// and never again after it's finished or skipped. It doesn't block links people share to a claim.
// Six short steps: five with an animated illustration, then picking interests for the Feed (drawn in code, see .wt-* in index.css).
import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, Apple, Pill, Moon, Dumbbell, Search, Smartphone, BadgeCheck, Flame, ScanSearch, Sparkles } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_THEMES } from "./evidence-levels.js";
import { useAiAnswersOn } from "./AiAnswer.jsx";
import { InterestChips } from "./InterestPicker.jsx";
import { readInterests, saveInterests } from "./lib/interests.js";
import { SANS } from "./ui.jsx";

const KEY = "medcheck.welcomed.v1";

export function shouldShowWelcome(screen, storage = globalThis.localStorage) {
  if (screen !== "feed") return false;
  try {
    return !storage?.getItem(KEY);
  } catch {
    return false;
  }
}

/* ---------- Illustrations ---------- */

// Four bars rising to their evidence strength, each topped with a health icon.
function RisingBars() {
  const bars = [
    { Icon: Apple, level: "strong", h: 150 },
    { Icon: Moon, level: "limited", h: 118 },
    { Icon: Pill, level: "unclear", h: 84 },
    { Icon: Dumbbell, level: "contradicts", h: 52 },
  ];
  return (
    <div className="wt-bars" aria-hidden="true">
      {bars.map(({ Icon, level, h }, i) => (
        <div key={level} className="wt-bar-col" style={{ animationDelay: `${0.15 + i * 0.12}s` }}>
          <span className="wt-bar-icon" style={{ background: LEVEL_THEMES[level].barOnDark, animationDelay: `${0.5 + i * 0.12}s` }}>
            <Icon size={15} color="var(--w-on-accent)" strokeWidth={2.4} />
          </span>
          <span
            className="wt-bar"
            style={{
              height: h,
              background: `linear-gradient(180deg, ${LEVEL_THEMES[level].barOnDark} 0%, ${EVIDENCE_LEVELS[level].color} 100%)`,
              animationDelay: `${0.15 + i * 0.12}s`,
            }}
          />
          <span className="wt-bar-label">{EVIDENCE_LEVELS[level].label.split(" ")[0]}</span>
        </div>
      ))}
    </div>
  );
}

// See a claim → check it → know how strong the evidence is, drawn as a loop.
function Loop() {
  const node = (Icon, label, cls) => (
    <div className={`wt-node ${cls}`}>
      <span className="wt-node-tile">
        <Icon size={22} />
      </span>
      <span className="wt-node-label">{label}</span>
    </div>
  );
  return (
    <div className="wt-loop" aria-hidden="true">
      <svg viewBox="0 0 300 230" className="wt-loop-lines">
        <path d="M118 52 C 50 70, 40 130, 62 160" />
        <path d="M182 52 C 250 70, 260 130, 238 160" />
        <path d="M95 200 C 130 222, 170 222, 205 200" />
      </svg>
      {node(Smartphone, "See a claim", "wt-n1")}
      {node(Search, "Check it", "wt-n2")}
      {node(BadgeCheck, "Know the evidence", "wt-n3")}
    </div>
  );
}

// Real claims with the ratings MedCheck gives them (tests/pages.test.ts checks they still match).
export const DEMO_POSTS = [
  { id: "vitamin-c-colds", text: "Vitamin C prevents colds", level: "contradicts" },
  { id: "mouth-taping-sleep", text: "Mouth taping helps you sleep", level: "unclear" },
  { id: "exercise-depression", text: "Exercise helps treat depression", level: "strong" },
];
export const DEMO_ANSWER = { id: "knuckle-cracking-arthritis", question: "Does cracking your knuckles cause arthritis?", level: "contradicts", short: "Studies comparing crackers to non-crackers find no difference." };

// The same posts before and after MedCheck.
function BeforeAfter() {
  const phone = (after) => (
    <div className={`wt-phone ${after ? "wt-after" : "wt-before"}`}>
      {DEMO_POSTS.map((p, i) => (
        <div key={p.text} className="wt-post" style={{ animationDelay: `${0.2 + i * 0.12 + (after ? 0.5 : 0)}s` }}>
          <span className="wt-post-text">{p.text}</span>
          {after ? (
            <span className="wt-chip" style={{ background: LEVEL_THEMES[p.level].barOnDark }}>
              {EVIDENCE_LEVELS[p.level].label}
            </span>
          ) : (
            <span className="wt-chip wt-chip-q">???</span>
          )}
        </div>
      ))}
    </div>
  );
  return (
    <div className="wt-ba" aria-hidden="true">
      <div>
        {phone(false)}
        <div className="wt-ba-label">before</div>
      </div>
      <span className="wt-ba-arrow">→</span>
      <div>
        {phone(true)}
        <div className="wt-ba-label" style={{ color: "var(--w-accent)" }}>with MedCheck</div>
      </div>
    </div>
  );
}

// A question, then its rating and answer typing in, then a look inside at the studies.
function SearchDemo() {
  return (
    <div className="wt-ask" aria-hidden="true">
      <div className="wt-bubble wt-q">{DEMO_ANSWER.question}</div>
      <div className="wt-bubble wt-a">
        <span className="wt-a-chip" style={{ background: LEVEL_THEMES[DEMO_ANSWER.level].barOnDark }}>{EVIDENCE_LEVELS[DEMO_ANSWER.level].label}</span>
        <span className="wt-typing">{DEMO_ANSWER.short}</span>
      </div>
      <div className="wt-bubble wt-shot">
        <ScanSearch size={16} /> Evidence X-Ray: see the studies
        <span className="wt-scan" />
      </div>
    </div>
  );
}

// A small progress card with a streak and a grid that fills in.
function StreakDemo() {
  const cells = Array.from({ length: 70 }, (_, i) => {
    const r = Math.sin(i * 12.9898) * 43758.5453;
    const v = r - Math.floor(r);
    return i > 52 ? 0.9 : v > 0.55 ? v : 0;
  });
  return (
    <div className="wt-streak" aria-hidden="true">
      <div className="wt-streak-top">
        <span style={{ fontFamily: SANS, fontWeight: 600, fontSize: 16 }}>Your progress</span>
        <span className="wt-flame"><Flame size={13} /> 7 days</span>
      </div>
      <div className="wt-streak-stats">
        <div><small>CLAIMS READ</small><b>24</b></div>
        <div><small>QUIZ SCORE</small><b>83%</b></div>
      </div>
      <div className="wt-grid">
        {cells.map((v, i) => (
          <span key={i} style={{ background: v ? `rgba(var(--w-accent-rgb), ${0.25 + v * 0.75})` : "rgba(var(--w-ink-rgb), 0.07)", animationDelay: `${(i % 10) * 0.05 + Math.floor(i / 10) * 0.03}s` }} />
        ))}
      </div>
    </div>
  );
}

/* ---------- Steps ---------- */

const STEPS = [
  {
    title: <>What if you <em>knew</em> which health tips were real?</>,
    sub: "Imagine scrolling past a claim and seeing how strong the evidence is, right away.",
    art: RisingBars,
    next: "How does it work?",
  },
  {
    title: <>By checking the <em>evidence</em>.</>,
    sub: "Every rating links to the real studies behind it, from Strong evidence to Contradicts claim.",
    art: Loop,
    next: "Show me",
  },
  {
    title: <>MedCheck turns <em>noise</em> into answers.</>,
    sub: "The same posts you already see, now with a clear verdict.",
    art: BeforeAfter,
    next: "Next",
  },
  {
    title: <>Look up <em>anything</em> you've heard.</>,
    sub: "Get the rating and a short answer. If we haven't rated it yet, MedCheck searches PubMed and other research databases and shows you the studies.",
    art: SearchDemo,
    next: "Next",
  },
  {
    title: <>Learn it, and <em>keep</em> it.</>,
    sub: "Build a streak with the daily myth check and watch your progress add up in Saved.",
    art: StreakDemo,
    next: "Next",
  },
  {
    title: <>What are you <em>curious</em> about?</>,
    sub: "Your Feed shows these first. Pick as many as you like, or none for a bit of everything. It stays on your device.",
    picks: true,
    next: "Let's start",
  },
];

export default function Welcome({ onDone, onAsk }) {
  const aiOn = useAiAnswersOn();
  const [step, setStep] = useState(0);
  const heading = useRef(null);
  const last = step === STEPS.length - 1;

  const [picked, setPicked] = useState(readInterests);
  const finish = (next) => {
    saveInterests(picked);
    try {
      localStorage.setItem(KEY, new Date().toISOString());
    } catch {
      // storage blocked: the welcome may show again next time, which is harmless
    }
    next();
  };

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && finish(onDone);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const { title, sub, art: Art, picks, next } = STEPS[step];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="welcome">
      <div className="welcome-card">
        <div className="wt-top">
          <button className="wt-icon-btn" onClick={() => setStep((s) => Math.max(0, s - 1))} aria-label="Back" style={{ visibility: step ? "visible" : "hidden" }}>
            <ChevronLeft size={22} />
          </button>
          <div className="wt-progress" role="progressbar" aria-label="Welcome tour" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
            {STEPS.map((_, i) => (
              <span key={i} className={i <= step ? "on" : ""} />
            ))}
          </div>
          <button className="wt-skip" onClick={() => finish(onDone)} style={{ visibility: last ? "hidden" : "visible" }}>
            Skip
          </button>
        </div>

        <div key={step} className="wt-step">
          <h1 id="welcome-title" ref={heading} tabIndex={-1} className="wt-title">
            {title}
          </h1>
          <p className="wt-sub">{sub}</p>
          <div className="wt-art">
            {picks ? <InterestChips picked={picked} onChange={setPicked} /> : <Art />}
          </div>
        </div>

        <div className="wt-actions">
          <button className="welcome-primary" onClick={() => (last ? finish(onDone) : setStep(step + 1))}>
            {last && <Sparkles size={16} aria-hidden="true" style={{ marginRight: 6, verticalAlign: -2 }} />}
            {next}
          </button>
          {/* Ask only gives full answers while AI is on, so it's only offered here then. */}
          {last && aiOn && <button className="welcome-secondary" onClick={() => finish(onAsk)}>Ask a question first</button>}
          <p style={{ fontFamily: SANS, fontSize: 12, color: "rgba(var(--w-ink-rgb), 0.55)", textAlign: "center", margin: "12px 0 0" }}>
            MedCheck is for learning, not medical advice.
          </p>
        </div>
      </div>
    </div>
  );
}
