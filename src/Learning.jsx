// Saved > Progress, under the streak card: a summary of the last 7 days and how far along each topic is.
// Worked out on this device (src/lib/learning.js). No AI, and nothing is sent anywhere.
import React from "react";
import { ChevronRight } from "lucide-react";
import { topicProgress, weekSummary } from "./lib/learning.js";
import { TOPIC_LOOKS, TopicIcon } from "./Topics.jsx";
import { COLORS, ClaimRow } from "./ui.jsx";

const TOPICS_SHOWN = 5;
const MISSED_SHOWN = 3;
const times = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Week({ topics, activity, onOpenTopic }) {
  const w = weekSummary(topics, activity);
  if (!w.activeDays) {
    return (
      <section className="card learn" aria-labelledby="week-title">
        <h2 id="week-title">Your last 7 days</h2>
        <p>Nothing yet. Read a claim or try Myth or Fact, and what you learned shows up here.</p>
      </section>
    );
  }
  const answers = w.quiz + w.unsure;
  return (
    <section className="card learn" aria-labelledby="week-title">
      <h2 id="week-title">Your last 7 days</h2>
      <p>
        You were here on {times(w.activeDays, "day")}
        {w.claims.length > 0 && <> and read {times(w.claims.length, "claim")}{w.topTopic && w.claims.length > 1 && <>, mostly about {w.topTopic.toLowerCase()}</>}</>}.
        {answers > 0 && <> In Myth or Fact you got {w.correct} of {answers} right{w.unsure > 0 && <> and said "not sure" {w.unsure === 1 ? "once" : `${w.unsure} times`}</>}.</>}
      </p>
      {w.missed.length > 0 && (
        <>
          <h3>Worth another look</h3>
          {w.missed.slice(-MISSED_SHOWN).reverse().map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)}
        </>
      )}
    </section>
  );
}

export default function Learning({ topics, activity, onOpenTopic }) {
  const [all, setAll] = React.useState(false);
  const progress = topicProgress(topics, activity);
  return (
    <>
      <Week topics={topics} activity={activity} onOpenTopic={onOpenTopic} />
      <section className="card learn" aria-labelledby="topics-title">
        <h2 id="topics-title">Topic by topic</h2>
        <ul className="topic-bars">
          {(all ? progress : progress.slice(0, TOPICS_SHOWN)).map((p) => (
            <li key={p.id} style={{ "--hue": TOPIC_LOOKS[p.id].hue }}>
              <button type="button" disabled={!p.next} onClick={() => onOpenTopic(p.next)}>
                <TopicIcon id={p.id} />
                <span className="topic-bar-text">
                  <span><strong>{p.label}</strong><span>{p.done} of {p.total} read</span></span>
                  <i aria-hidden="true"><b style={{ width: `${p.share * 100}%` }} /></i>
                  <small>{p.next ? `Next: ${p.next.claim}` : "You've read them all."}</small>
                </span>
                {p.next && <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
        {progress.length > TOPICS_SHOWN && <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer topics" : `Show all ${progress.length} topics`}</button>}
        <p className="meta" style={{ margin: "14px 0 0" }}>Your progress stays on this device.</p>
      </section>
    </>
  );
}
