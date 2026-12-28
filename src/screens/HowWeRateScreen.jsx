// How we rate evidence: what the four ratings mean and how claims are reviewed.
import React from "react";
import { LEVEL_DEFINITIONS, LEVEL_ORDER } from "../evidence-levels.js";
import { CONFIDENCE, VERDICTS } from "../lib/verdicts.js";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import { BackButton, COLORS, SANS, Disclaimer, EvidenceMeter, ScreenTitle } from "../ui.jsx";

// Keep this list true to what the team actually does today. Add steps (for example,
// a teacher's or doctor's review) only once they are really happening.
const REVIEW_STEPS = [
  "We start from strong sources: systematic reviews such as Cochrane, guideline groups such as the CDC or WHO, and major medical journals.",
  "For claims our team wrote, we check every explanation and rating against its sources by hand before it's published.",
  "Every page lists its sources, its limitations, and what new evidence would change our conclusion.",
];

// Claims with these labels stay in the app while AI is off, so what the labels mean is always shown.
// LIVE_AI_STEPS are about new AI writing, so they show only while it's on.
const AI_STEPS = [
  "Claims labeled \"Drafted with AI help, checked by the MedCheck team\" were first written by an AI that only summarizes its sources: PubMed studies and pages from trusted health organizations such as MedlinePlus, the CDC, the NHS and Mayo Clinic.",
  "Our rating rules, not the AI, pick the rating from what those sources found.",
  "Claims labeled \"Under review\" were also summarized by an AI. They're in the app, but no one on our team has checked them line by line yet, so read their sources first.",
  "A claim that no one has checked line by line is taken down after two reports.",
];
const LIVE_AI_STEPS = [
  "A second AI checks new drafts against their sources. Then a person on our team decides if a claim goes in the app.",
  "The AI never writes about diagnoses, treatment choices, medicines, doses, a person's own symptoms or test results, or emergencies. Those go to our team.",
];

const paragraph = { fontFamily: SANS, fontSize: 15, lineHeight: 1.6, color: COLORS.body, margin: "0 0 14px" };

export default function HowWeRateScreen({ onBack }) {
  const aiOn = useAiAnswersOn();
  return (
    <div className="page">
      <BackButton onClick={onBack} />
      <div>
        <ScreenTitle
          title="How we rate evidence"
          subtitle="We don't label claims true or false. We rate how strong the research behind them is."
        />

        {LEVEL_ORDER.map((level) => (
          <div key={level} className="card" style={{ padding: "16px 18px", marginBottom: 12 }}>
            <EvidenceMeter level={level} />
            <p style={{ ...paragraph, margin: "10px 0 0" }}>{LEVEL_DEFINITIONS[level]}</p>
          </div>
        ))}

        <h2 className="section-heading" style={{ marginTop: 32 }}>The detail behind a rating</h2>
        <p style={paragraph}>
          The four ratings above are what you see everywhere. Newer claims also explain two things underneath: the verdict, which
          is the exact reason a claim got its rating, and the confidence, which is how sure we can be of it. We never give a
          percentage, because no honest one exists.
        </p>
        {[["Verdict", VERDICTS], ["Confidence", CONFIDENCE]].map(([name, set]) => (
          <dl key={name} aria-label={name} className="card" style={{ ...paragraph, padding: "14px 18px 8px" }}>
            {Object.values(set).map((x) => <div key={x.label} style={{ marginBottom: 6 }}><dt style={{ fontWeight: 700, display: "inline" }}>{x.label}: </dt><dd style={{ margin: 0, display: "inline" }}>{x.means}</dd></div>)}
          </dl>
        ))}
        <p style={paragraph}>
          Written rules set the confidence, not an AI. It starts from the best kind of study, then drops for studies that disagree,
          only watched people, were small, looked at a narrow group, or stand alone, and when a database didn't answer. The rules ask
          the same kinds of questions as GRADE, a method experts use, but ours is a simpler student version, not a GRADE rating.
        </p>

        <h2 className="section-heading" style={{ marginTop: 32 }}>
          How we review a claim
        </h2>
        <ol style={{ ...paragraph, paddingLeft: 20 }}>
          {REVIEW_STEPS.map((step) => (
            <li key={step} style={{ marginBottom: 8 }}>
              {step}
            </li>
          ))}
        </ol>

        <h2 className="section-heading" style={{ marginTop: 32 }}>Claims written with AI</h2>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          {(aiOn ? [...AI_STEPS, ...LIVE_AI_STEPS] : [...AI_STEPS, "AI writing is off right now, so no new claims are being written this way."]).map((step) => (
            <li key={step} style={{ marginBottom: 8 }}>{step}</li>
          ))}
        </ul>

        <h2 className="section-heading" style={{ marginTop: 32 }}>Why ratings can change</h2>
        <p style={paragraph}>
          Science keeps going. When important new research comes out, we review the claim again and update its
          rating and the date on its page. A person decides every change to a published rating.
        </p>
        <Disclaimer />
      </div>
    </div>
  );
}
