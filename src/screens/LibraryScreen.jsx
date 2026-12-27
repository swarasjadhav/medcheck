// Library: what you saved, what you looked up, and what you've learned.
import React, { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { readActivity } from "../lib/activity.js";
import { shortDate } from "../lib/radar.js";
import { clearSearches, readSearches, removeSearch } from "../lib/recent-searches.js";
import { COLORS, SANS, ClaimRow, ScreenTitle, primaryButton } from "../ui.jsx";
import ProgressCard from "../ProgressCard.jsx";
import SavedScreen from "./SavedScreen.jsx";

const TABS = [
  { id: "saved", label: "Saved" },
  { id: "history", label: "History" },
  { id: "learning", label: "Learning" },
];
const OPENED_SHOWN = 20;

let lastTab = "saved"; // so Back from a claim or the quiz returns to the same part

function History({ topics, onOpenTopic, onSearch }) {
  const [searches, setSearches] = useState(readSearches);
  const opened = readActivity().claims.map((id) => topics.find((t) => t.id === id)).filter(Boolean).reverse().slice(0, OPENED_SHOWN);
  return (
    <>
      <section aria-labelledby="searches-title" className="page-section">
        <h2 id="searches-title">Searches</h2>
        <p className="section-note">Kept only on this device. Signing out clears them.</p>
        {searches.length === 0 ? (
          <p className="empty-note">Nothing yet. Claims you look up on Check show up here.</p>
        ) : (
          <>
            <ul className="question-list">
              {searches.map((s) => (
                <li key={s.text}>
                  <button onClick={() => onSearch(s.text)}>{s.text}<span className="meta" style={{ flexShrink: 0 }}>{shortDate(s.at)}</span></button>
                  <button aria-label={`Remove search: ${s.text}`} onClick={() => setSearches(removeSearch(s.text))} style={{ width: 44, height: 44, border: "none", background: "none", cursor: "pointer" }}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <button className="text-button" onClick={() => setSearches(clearSearches())}>Clear all searches</button>
          </>
        )}
      </section>
      <section aria-labelledby="opened-title" className="page-section">
        <h2 id="opened-title">Claims you've opened</h2>
        {opened.length === 0 ? <p className="empty-note">Open any claim and it shows up here.</p> : opened.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)}
      </section>
    </>
  );
}

export default function LibraryScreen({ topics, onOpenTopic, onSearch, onOpenQuiz, ...saves }) {
  const [tab, setTab] = useState(lastTab);
  const pick = (id) => { lastTab = id; setTab(id); };
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id;
    pick(next);
    document.getElementById(`library-tab-${next}`)?.focus();
  };
  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg, fontFamily: SANS, padding: "24px 20px 28px" }}>
      <ScreenTitle title="Library" />
      <div role="tablist" aria-label="Library" className="segments" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button key={t.id} id={`library-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="library-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${tab}`}>
        {tab === "saved" && <SavedScreen topics={topics} onOpenTopic={onOpenTopic} {...saves} />}
        {tab === "history" && <History topics={topics} onOpenTopic={onOpenTopic} onSearch={onSearch} />}
        {tab === "learning" && (
          <>
            <section aria-labelledby="quiz-title" className="page-section">
              <h2 id="quiz-title">Test yourself</h2>
              <p className="section-note">Today's myth and six true or false questions, with the evidence after each answer.</p>
              <button style={primaryButton} onClick={onOpenQuiz}>Start the quiz <ArrowRight size={16} aria-hidden="true" /></button>
            </section>
            <ProgressCard />
          </>
        )}
      </div>
    </div>
  );
}
