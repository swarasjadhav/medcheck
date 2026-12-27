// Quiz: six random true-or-false claims. After each answer, right or wrong, people see the
// evidence rating and links to the articles behind it. src/lib/quiz.js picks the questions.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, X, RotateCcw, ArrowRight } from "lucide-react";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import { COLORS, LEVEL_COLORS, SANS, SERIF, ClaimRow, EvidenceMeter, SectionLabel, SourceLink, primaryButton, secondaryButton } from "../ui.jsx";
import DailyMyth from "../DailyMyth.jsx";
import { recordActivity } from "../lib/activity.js";
import { dailyMyth } from "../lib/daily-myth.js";
import { isFairQuestion, markSeen, pickRound, quizAnswer, readSeen, saveSeen } from "../lib/quiz.js";

const SOURCES_SHOWN = 3;
const ANSWER_LINE = { strong: "It's true.", limited: "The evidence leans true.", contradicts: "It's false." };

function newRound(topics) {
  const before = readSeen();
  const { round, seen } = pickRound(topics, before, { avoid: dailyMyth(topics.filter(isFairQuestion))?.topic });
  if (seen !== before) saveSeen(seen);
  return round;
}

/** What people see after answering: right or not, the rating, the short answer, the buttons (children) and the articles. */
function Result({ topic, isRight, children }) {
  const [showAll, setShowAll] = useState(false);
  const info = EVIDENCE_LEVELS[topic.verdict];
  const colors = LEVEL_COLORS[topic.verdict];
  const sources = showAll ? topic.sources : topic.sources.slice(0, SOURCES_SHOWN);
  const Icon = isRight ? Check : X;
  return (
    <>
      <div
        role="status"
        style={{
          background: colors.tint,
          border: `1px solid ${colors.line}`,
          borderRadius: 14,
          padding: "14px 16px",
          marginBottom: 18,
          fontFamily: SANS,
          fontSize: 14,
          lineHeight: 1.55,
          color: COLORS.body,
        }}
      >
        <p style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 10px", fontSize: 16, color: COLORS.dark }}>
          <Icon size={19} strokeWidth={2.5} aria-hidden="true" color={isRight ? LEVEL_COLORS.strong.color : LEVEL_COLORS.contradicts.color} />
          <span>
            <strong>{isRight ? "Right!" : "Not quite."}</strong> {ANSWER_LINE[topic.verdict]}
          </span>
        </p>
        <EvidenceMeter level={topic.verdict} />
        <p style={{ margin: "8px 0 0" }}>{info.verdictNote}</p>
        <p style={{ margin: "8px 0 0" }}>{topic.short}</p>
        {topic.caution && (
          <p style={{ margin: "8px 0 0" }}>
            <strong>Caution:</strong> {topic.caution}
          </p>
        )}
      </div>
      {children}
      <SectionLabel>{topic.sources.length === 1 ? "The article behind this" : "The articles behind this"}</SectionLabel>
      {sources.map((s, i) => (
        <SourceLink key={i} source={s} />
      ))}
      {!showAll && topic.sources.length > SOURCES_SHOWN && (
        <button onClick={() => setShowAll(true)} style={{ ...secondaryButton, width: "100%", minHeight: 44, marginBottom: 20, fontSize: 13, flexShrink: 0 }}>
          Show all {topic.sources.length} articles
        </button>
      )}
    </>
  );
}

// Kept outside the component so "See full evidence" → Back returns to the same question.
let lastQuiz = null;

// Coming back to the quiz after finishing starts new questions, unless you left to read a claim.
function resume() {
  if (lastQuiz && lastQuiz.index >= lastQuiz.round.length && !lastQuiz.readingClaim) lastQuiz = null;
  return lastQuiz;
}

export default function QuizScreen({ topics, onOpenTopic }) {
  const [round, setRound] = useState(() => resume()?.round || newRound(topics));
  const [index, setIndex] = useState(() => lastQuiz?.index || 0);
  const [answers, setAnswers] = useState(() => lastQuiz?.answers || []); // true or false for each question
  const mythTopics = useMemo(() => topics.filter(isFairQuestion), [topics]);

  useEffect(() => {
    lastQuiz = { round, index, answers };
  }, [round, index, answers]);

  const finished = index >= round.length;
  const topic = round[index];
  const answer = answers[index];
  const answered = answer !== undefined;
  const score = round.filter((t, i) => answers[i] === quizAnswer(t)).length;

  const screen = useRef(null);
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0; // the articles may have been scrolled
  }, [index]);

  // A question counts as asked once it's on screen, so it won't come up again soon.
  useEffect(() => {
    if (topic) markSeen(topic.id);
  }, [topic]);

  const readClaim = (t) => {
    if (lastQuiz) lastQuiz.readingClaim = true;
    onOpenTopic(t);
  };

  const pick = (value) => {
    if (answered) return;
    setAnswers((a) => [...a.slice(0, index), value]);
    recordActivity("quiz", { correct: value === quizAnswer(topic) });
  };

  const restart = () => {
    setRound(newRound(topics));
    setIndex(0);
    setAnswers([]);
  };

  if (finished) {
    const missed = round.filter((t, i) => answers[i] !== quizAnswer(t));
    return (
      <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg, padding: "28px 20px" }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <SectionLabel>Quiz complete</SectionLabel>
          <h1 style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 600, color: COLORS.dark, margin: "0 0 6px" }}>
            {score} / {round.length}
          </h1>
          <p style={{ fontFamily: SANS, fontSize: 14, color: COLORS.muted, margin: "0 0 18px", lineHeight: 1.5 }}>
            {score === round.length
              ? "Perfect! You know what the evidence says."
              : "Spotting myths takes practice. Open the claims below to see the evidence."}
          </p>
          <button onClick={restart} style={primaryButton}>
            <RotateCcw size={15} aria-hidden="true" />
            New questions
          </button>
        </div>
        {missed.length > 0 && (
          <>
            <SectionLabel>Review the ones you missed</SectionLabel>
            {missed.map((t) => (
              <ClaimRow key={t.id} topic={t} onOpen={readClaim} />
            ))}
          </>
        )}
      </div>
    );
  }

  return (
    <div
      ref={screen}
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        background: COLORS.bg,
        padding: "20px 20px 12px",
        overflowY: "auto",
      }}
    >
      <h1 className="sr-only">Quiz: today's myth check, and true or false</h1>
      {index === 0 && answers.length === 0 && <DailyMyth topics={mythTopics} onOpenTopic={readClaim} />}
      <div
        role="progressbar"
        aria-label="Quiz progress"
        aria-valuemin={1}
        aria-valuemax={round.length}
        aria-valuenow={index + 1}
        style={{ display: "flex", gap: 5, marginBottom: 20 }}
      >
        {round.map((t, i) => (
          <div
            key={t.id}
            style={{ flex: 1, height: 4, borderRadius: 2, background: i <= index ? COLORS.teal : COLORS.border }}
          />
        ))}
      </div>

      <SectionLabel style={{ marginBottom: 10 }}>
        True or false? · Question {index + 1} of {round.length}
      </SectionLabel>

      <h2 style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 700, letterSpacing: -0.8, color: COLORS.dark, lineHeight: 1.2, margin: "0 0 20px" }}>
        "{topic.claim}"
      </h2>

      <div role="group" aria-label="True or false?" style={{ display: "flex", gap: 10, marginBottom: 18 }}>
        {[true, false].map((value) => {
          const Icon = value ? Check : X;
          const chosen = answer === value;
          const isCorrect = answered && value === quizAnswer(topic);
          const edge = isCorrect ? LEVEL_COLORS.strong.color : chosen ? LEVEL_COLORS.contradicts.color : COLORS.border;
          return (
            <button
              key={String(value)}
              onClick={() => pick(value)}
              disabled={answered}
              aria-pressed={chosen}
              style={{
                flex: 1,
                minHeight: 60,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                borderRadius: 14,
                border: `${answered && edge !== COLORS.border ? 2 : 1}px solid ${edge}`,
                background: isCorrect ? LEVEL_COLORS.strong.tint : COLORS.white,
                color: COLORS.dark,
                fontFamily: SANS,
                fontSize: 17,
                fontWeight: 700,
                cursor: answered ? "default" : "pointer",
                opacity: answered && !isCorrect && !chosen ? 0.55 : 1,
              }}
            >
              <Icon size={19} strokeWidth={2.5} aria-hidden="true" color={COLORS.muted} />
              {value ? "True" : "False"}
            </button>
          );
        })}
      </div>

      {!answered && (
        <p style={{ fontFamily: SANS, fontSize: 13, color: COLORS.muted, margin: 0, lineHeight: 1.5 }}>
          Go with your gut. You'll see the evidence rating and the articles next.
        </p>
      )}

      {answered && (
        <Result key={topic.id} topic={topic} isRight={answer === quizAnswer(topic)}>
          <div style={{ display: "flex", gap: 10, marginBottom: 22 }}>
            <button onClick={() => readClaim(topic)} style={{ ...secondaryButton, flex: 1, minHeight: 44, fontSize: 13 }}>
              See full evidence
            </button>
            <button onClick={() => setIndex((i) => i + 1)} style={{ ...primaryButton, flex: 1, minHeight: 44, fontSize: 13 }}>
              {index + 1 >= round.length ? "See results" : "Next"}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </Result>
      )}
    </div>
  );
}
