// Myth or Fact: six random claims to call a myth, a fact or "not sure". After each answer, right or wrong, people see the
// evidence rating and links to the articles behind it. src/lib/quiz.js picks the questions.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleHelp, X, RotateCcw, ArrowRight } from "lucide-react";
import { COLORS, ClaimRow, EvidenceMeter, Reference, SectionLabel, primaryButton, secondaryButton } from "../ui.jsx";
import DailyMyth, { mythAnsweredToday } from "../DailyMyth.jsx";
import { recordActivity } from "../lib/activity.js";
import { dailyMyth } from "../lib/daily-myth.js";
import { isFairQuestion, markSeen, pickRound, quizAnswer, readSeen, saveSeen } from "../lib/quiz.js";

const SOURCES_SHOWN = 3;
const UNSURE = "unsure";
const CHOICES = [[false, "Myth", X], [true, "Fact", Check], [UNSURE, "Not sure", CircleHelp]];
/** The first two sentences of the explanation: why the claim holds up or doesn't. */
const whyText = (topic) => (topic.explanation || "").split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0, 2).join(" ");
const ANSWER_LINE = { strong: "It's a fact.", limited: "It leans fact: there's some support, but it isn't settled.", contradicts: "It's a myth." };

function newRound(topics) {
  const before = readSeen();
  const { round, seen } = pickRound(topics, before, { avoid: dailyMyth(topics.filter(isFairQuestion))?.topic });
  if (seen !== before) saveSeen(seen);
  return round;
}

/** What people see after answering: right or not, the rating, the short answer, the buttons (children) and the articles. */
function Result({ topic, isRight, unsure, children }) {
  const [showAll, setShowAll] = useState(false);
  const sources = showAll ? topic.sources : topic.sources.slice(0, SOURCES_SHOWN);
  return (
    <div className="appear">
      <div role="status" style={{ margin: "24px 0 20px", fontSize: 15, lineHeight: 1.6, color: COLORS.body }}>
        <p style={{ margin: "0 0 12px", fontSize: 19, letterSpacing: -0.3, color: COLORS.dark }}>
          {!unsure && <strong>{isRight ? "Right! " : "Not quite. "}</strong>}{ANSWER_LINE[topic.verdict]}
        </p>
        <EvidenceMeter level={topic.verdict} />
        <p style={{ margin: "12px 0 0" }}>{topic.short}</p>
        {whyText(topic) && <p style={{ margin: "8px 0 0" }}><strong>Why:</strong> {whyText(topic)}</p>}
        {topic.caution && (
          <p style={{ margin: "8px 0 0" }}>
            <strong>Caution:</strong> {topic.caution}
          </p>
        )}
      </div>
      {children}
      <SectionLabel style={{ marginTop: 24 }}>{topic.sources.length === 1 ? "The article behind this" : "The articles behind this"}</SectionLabel>
      <ol className="card reference-list">
        {sources.map((s, i) => <Reference key={i} source={s} number={i + 1} />)}
      </ol>
      {!showAll && topic.sources.length > SOURCES_SHOWN && (
        <button type="button" className="text-button" onClick={() => setShowAll(true)}>Show all {topic.sources.length} articles</button>
      )}
    </div>
  );
}

/** The score as a ring that fills up. */
function Ring({ score, total }) {
  const r = 46;
  const full = 2 * Math.PI * r;
  return (
    <svg className="ring" width="116" height="116" viewBox="0 0 116 116" role="img" aria-label={`${score} out of ${total}`} style={{ "--full": full }}>
      <circle cx="58" cy="58" r={r} fill="none" stroke={COLORS.chip} strokeWidth="10" />
      <circle cx="58" cy="58" r={r} fill="none" stroke={COLORS.primary} strokeWidth="10" strokeLinecap="round" strokeDasharray={full} strokeDashoffset={full * (1 - score / total)} transform="rotate(-90 58 58)" opacity={score ? 1 : 0} />
      <text x="58" y="66" textAnchor="middle" fontSize="25" fontWeight="700" letterSpacing="-0.8" fill={COLORS.dark}>{score}/{total}</text>
    </svg>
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
  const [answers, setAnswers] = useState(() => lastQuiz?.answers || []); // true, false or "unsure" for each question
  const mythTopics = useMemo(() => topics.filter(isFairQuestion), [topics]);

  useEffect(() => {
    lastQuiz = { round, index, answers };
  }, [round, index, answers]);

  // Today's myth also opens the Feed. Once it's answered there, the quiz starts with its own questions.
  const [showMyth] = useState(() => !mythAnsweredToday(mythTopics));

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

  // The latest claims can arrive after the first round was picked, and change which myth is today's.
  // If it's now also in this round, and nothing is answered yet, pick again so it isn't asked twice.
  const mythId = dailyMyth(mythTopics)?.topic.id;
  useEffect(() => {
    if (index === 0 && answers.length === 0 && round.some((t) => t.id === mythId)) setRound(newRound(topics));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mythId]);

  const readClaim = (t) => {
    if (lastQuiz) lastQuiz.readingClaim = true;
    onOpenTopic(t);
  };

  const pick = (value) => {
    if (answered) return;
    setAnswers((a) => [...a.slice(0, index), value]);
    recordActivity("quiz", { claimId: topic.id, correct: value === quizAnswer(topic), unsure: value === UNSURE });
  };

  const restart = () => {
    setRound(newRound(topics));
    setIndex(0);
    setAnswers([]);
  };

  if (finished) {
    const missed = round.filter((t, i) => answers[i] !== quizAnswer(t));
    return (
      <div className="page" key="score">
        <div className="card score">
          <Ring score={score} total={round.length} />
          <h1>{score === round.length ? "Perfect round" : score >= round.length / 2 ? "Nice work" : "Good practice"}</h1>
          <p>
            {score === round.length
              ? "You know what the evidence says."
              : "Spotting myths takes practice. Open the claims below to see the evidence."}
          </p>
          <button type="button" onClick={restart} style={primaryButton}>
            <RotateCcw size={16} aria-hidden="true" />
            New questions
          </button>
        </div>
        {missed.length > 0 && (
          <section className="page-section" aria-labelledby="missed-title">
            <h2 id="missed-title">Look again at these</h2>
            {missed.map((t) => (
              <ClaimRow key={t.id} topic={t} onOpen={readClaim} />
            ))}
          </section>
        )}
      </div>
    );
  }

  return (
    <div ref={screen} className="page">
      <h1 className="sr-only">Myth or Fact: today's myth check, and six quick claims</h1>
      {showMyth && index === 0 && answers.length === 0 && <div style={{ marginBottom: 28 }}><DailyMyth topics={mythTopics} onOpenTopic={readClaim} /></div>}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16 }}>
        <div role="progressbar" aria-label="Quiz progress" aria-valuemin={1} aria-valuemax={round.length} aria-valuenow={index + 1} className="quiz-progress">
          {round.map((t, i) => (
            <i key={t.id} className={answers[i] !== undefined ? (answers[i] === quizAnswer(t) ? "right" : answers[i] === UNSURE ? "unsure" : "wrong") : i === index ? "now" : undefined} />
          ))}
        </div>
        <span className="meta">{index + 1} of {round.length}</span>
      </div>

      <div className="card quiz-card appear" key={topic.id}>
        <SectionLabel style={{ margin: 0 }}>Myth or fact?</SectionLabel>
        <h2>{topic.claim}</h2>

        <div role="group" aria-label="Myth or fact?" className="answers">
          {CHOICES.map(([value, label, Icon]) => {
            const chosen = answer === value;
            const isCorrect = answered && value === quizAnswer(topic);
            return (
              <button key={String(value)} type="button" onClick={() => pick(value)} disabled={answered} aria-pressed={chosen} className={isCorrect ? "right" : chosen && value !== UNSURE ? "wrong" : answered && !chosen ? "dim" : undefined}>
                <Icon size={20} strokeWidth={2.5} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {!answered && <p style={{ fontSize: 14, color: COLORS.muted, margin: "16px 0 0", lineHeight: 1.5, textAlign: "center" }}>Go with your gut, or say you're not sure. You'll see the evidence next.</p>}

        {answered && (
          <Result topic={topic} isRight={answer === quizAnswer(topic)} unsure={answer === UNSURE}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="button" onClick={() => setIndex((i) => i + 1)} style={{ ...primaryButton, flex: "1 1 150px", minHeight: 48 }}>
                {index + 1 >= round.length ? "See results" : "Next question"}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => readClaim(topic)} style={{ ...secondaryButton, flex: "1 1 150px", minHeight: 48 }}>
                See full evidence
              </button>
            </div>
          </Result>
        )}
      </div>
    </div>
  );
}
