// How we rate evidence: what the four ratings mean and how claims are reviewed.
import React from "react";
import { ChevronLeft } from "lucide-react";
import { LEVEL_DEFINITIONS, LEVEL_ORDER } from "../evidence-levels.js";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import { allCorrections, describeCorrection, formatDate } from "../lib/evidence-breakdown.js";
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

// How errors and outdated claims get fixed. Keep this true to what the team really does.
const FIX_STEPS = [
  "Anyone can tap Report on a claim, no account needed, to tell us something is wrong, out of date, or that a study says something different.",
  "Someone on our team reads every report, checks the sources, and either fixes the page or decides no change is needed.",
  "A claim that gets two reports while it's labeled \"Summarized by AI\" is taken down until our team checks it.",
  "Every change to a rating or to the facts is listed on the claim's page under \"What changed\", with the date, and below in Recent changes. We don't quietly edit and move on.",
  "Each page shows when we last reviewed it. Pages over a year old say so, and go on our list to check again.",
];

const paragraph = { fontFamily: SANS, fontSize: 14.5, lineHeight: 1.6, color: COLORS.body, margin: "0 0 14px" };

export default function HowWeRateScreen({ onBack, topics = [], onOpenTopic }) {
  const aiOn = useAiAnswersOn();
  const changes = allCorrections(topics);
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
          Science keeps going, and we make mistakes too. One study is rarely the final word, so when the sources on a
          claim disagree, its page says so and shows which ones point each way.
        </p>

        <h2 className="section-heading">How we fix mistakes and outdated claims</h2>
        <ol style={{ ...paragraph, paddingLeft: 20 }}>
          {FIX_STEPS.map((step) => (
            <li key={step} style={{ marginBottom: 8 }}>
              {step}
            </li>
          ))}
        </ol>

        <h2 className="section-heading">Recent changes</h2>
        {changes.length === 0 ? (
          <p style={paragraph}>No changes yet.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: "0 0 14px" }}>
            {changes.map((c, i) => (
              <li key={i} style={{ background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: "12px 14px", marginBottom: 10, fontFamily: SANS, fontSize: 13.5, lineHeight: 1.5, color: COLORS.body }}>
                <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 4 }}>{formatDate(c.changedOn)}</div>
                {onOpenTopic ? (
                  <button
                    onClick={() => onOpenTopic(c.topic)}
                    style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: SANS, fontSize: 14, fontWeight: 600, color: COLORS.teal, textAlign: "left", minHeight: 44 }}
                  >
                    "{c.topic.claim}"
                  </button>
                ) : (
                  <strong>"{c.topic.claim}"</strong>
                )}
                <div>{describeCorrection(c)}</div>
              </li>
            ))}
          </ul>
        )}
        <Disclaimer />
      </div>
    </div>
  );
}
