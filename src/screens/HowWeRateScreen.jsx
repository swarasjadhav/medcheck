// How we rate evidence: what the four ratings mean and how claims are reviewed.
import React from "react";
import { ChevronLeft } from "lucide-react";
import { LEVEL_DEFINITIONS, LEVEL_ORDER } from "../evidence-levels.js";
import { CONFIDENCE, VERDICTS } from "../lib/verdicts.js";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import { COLORS, SANS, Disclaimer, EvidenceMeter, ScreenTitle } from "../ui.jsx";

// Keep this list true to what the team actually does today. Add steps (for example,
// a teacher's or doctor's review) only once they are really happening.
const REVIEW_STEPS = [
  "We start from strong sources: systematic reviews such as Cochrane, guideline groups such as the CDC or WHO, and major medical journals.",
  "For claims our team wrote, we check every explanation and rating against its sources by hand before it's published.",
  "Every page lists its sources, its limitations, and what new evidence would change our conclusion.",
];

// Shown only while AI summaries are switched on, so the page never describes something that isn't happening.
const AI_STEPS = [
  "Claims labeled \"Drafted with AI help, checked by the MedCheck team\" were first written by an AI that only summarizes its sources: PubMed studies and pages from trusted health organizations such as MedlinePlus, the CDC, the NHS and Mayo Clinic.",
  "Our rating rules, not the AI, pick the rating from what those sources found.",
  "A second AI checks every sentence against the sources. Then a person on our team reviews the rating and the summary, and nothing the AI wrote is shown until they approve it.",
  "The AI never writes about diagnoses, treatment choices, medicines, doses, a person's own symptoms or test results, or emergencies. Those go to our team. A claim is taken down after two reports.",
];

const paragraph = { fontFamily: SANS, fontSize: 14.5, lineHeight: 1.6, color: COLORS.body, margin: "0 0 14px" };

export default function HowWeRateScreen({ onBack }) {
  const aiOn = useAiAnswersOn();
  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg }}>
      <div style={{ padding: "16px 16px 0" }}>
        <button
          onClick={onBack}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            background: "none",
            border: "none",
            cursor: "pointer",
            color: COLORS.muted,
            fontFamily: SANS,
            fontSize: 14,
            padding: 6,
            minHeight: 44,
            minWidth: 44,
          }}
        >
          <ChevronLeft size={18} aria-hidden="true" />
          Back
        </button>
      </div>
      <div style={{ padding: "8px 20px 28px" }}>
        <ScreenTitle
          title="How we rate evidence"
          subtitle="We don't label claims true or false. We rate how strong the research behind them is."
        />

        {LEVEL_ORDER.map((level) => (
          <div
            key={level}
            style={{
              background: COLORS.white,
              border: `1px solid ${COLORS.border}`,
              borderRadius: 12,
              padding: "14px 16px",
              marginBottom: 10,
            }}
          >
            <EvidenceMeter level={level} />
            <p style={{ ...paragraph, margin: "8px 0 0", fontSize: 14 }}>{LEVEL_DEFINITIONS[level]}</p>
          </div>
        ))}

        <h2 className="section-heading" style={{ marginTop: 22 }}>Verdict and confidence</h2>
        <p style={paragraph}>
          Newer claims also show two separate answers. The verdict says what the evidence shows. The confidence says how sure we
          can be of it. We never give a percentage, because no honest one exists.
        </p>
        {[["Verdict", VERDICTS], ["Confidence", CONFIDENCE]].map(([name, set]) => (
          <dl key={name} aria-label={name} style={{ ...paragraph, background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: "12px 16px" }}>
            {Object.values(set).map((x) => <div key={x.label} style={{ marginBottom: 6 }}><dt style={{ fontWeight: 700, display: "inline" }}>{x.label}: </dt><dd style={{ margin: 0, display: "inline" }}>{x.means}</dd></div>)}
          </dl>
        ))}
        <p style={paragraph}>
          Written rules set the confidence, not an AI. It starts from the best kind of study, then drops for studies that disagree,
          only watched people, were small, looked at a narrow group, or stand alone, and when a database didn't answer. The rules ask
          the same kinds of questions as GRADE, a method experts use, but ours is a simpler student version, not a GRADE rating.
        </p>

        <h2 className="section-heading" style={{ marginTop: 22 }}>
          How we review a claim
        </h2>
        <ol style={{ ...paragraph, paddingLeft: 20 }}>
          {REVIEW_STEPS.map((step) => (
            <li key={step} style={{ marginBottom: 8 }}>
              {step}
            </li>
          ))}
        </ol>

        {aiOn && (
          <>
            <h2 className="section-heading">Claims summarized by AI</h2>
            <ul style={{ ...paragraph, paddingLeft: 20 }}>
              {AI_STEPS.map((step) => (
                <li key={step} style={{ marginBottom: 8 }}>{step}</li>
              ))}
            </ul>
          </>
        )}

        <h2 className="section-heading">Why ratings can change</h2>
        <p style={paragraph}>
          Science keeps going. When important new research comes out, we review the claim again and update its
          rating and the date on its page. A person decides every change to a published rating.
        </p>
        <Disclaimer />
      </div>
    </div>
  );
}
