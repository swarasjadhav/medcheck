// Saved: the claims the person bookmarked, what they looked up, and their progress.
import React, { useState } from "react";
import { Bookmark, ChevronRight, Compass, X } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_ORDER } from "../evidence-levels.js";
import { readActivity } from "../lib/activity.js";
import { shortDate } from "../lib/radar.js";
import { clearSearches, readSearches, removeSearch } from "../lib/recent-searches.js";
import { accountsEnabled } from "../lib/supabase.js";
import { COLORS, ClaimCard, ClaimRow, EmptyState, LevelIcon, ScreenTitle, primaryButton, secondaryButton } from "../ui.jsx";
import ProgressCard from "../ProgressCard.jsx";
import { WaitingList } from "../WaitingClaims.jsx";
import { UpdateNotes } from "../ResearchDetails.jsx";

const TABS = [
  { id: "saved", label: "Saved" },
  { id: "history", label: "History" },
  { id: "progress", label: "Progress" },
];
const OPENED_SHOWN = 20;
const FILTER_FROM = 3; // with fewer saved claims than this, filters only get in the way

// Kept outside the component, so Back from a claim returns to the same part.
let lastTab = "saved";
let lastLevel = null;

function SavedClaims({ topics, savedIds, onOpenTopic, onToggleSave, user, syncError, onGoToAccount, onBrowse }) {
  const [level, setLevel] = useState(lastLevel);
  const pick = (id) => { lastLevel = id; setLevel(id); };
  // Keep the order people saved them in (newest first), and skip ids we no longer have.
  const saved = savedIds.map((id) => topics.find((t) => t.id === id)).filter(Boolean);
  const levels = LEVEL_ORDER.filter((l) => saved.some((t) => t.verdict === l));
  const filtering = saved.length >= FILTER_FROM && levels.length > 1;
  const shown = filtering && levels.includes(level) ? saved.filter((t) => t.verdict === level) : saved;

  return (
    <section aria-label="Saved claims">
      {syncError && <p role="alert" style={{ fontSize: 14, color: COLORS.rust, margin: "0 0 14px" }}>{syncError}</p>}
      <UpdateNotes topics={topics} savedIds={savedIds} onOpenTopic={onOpenTopic} />
      <WaitingList topics={topics} />

      {saved.length === 0 ? (
        <EmptyState icon={Bookmark} title="Nothing saved yet" action={<button type="button" style={primaryButton} onClick={onBrowse}><Compass size={16} aria-hidden="true" /> Browse claims</button>}>
          Tap the bookmark on any claim to keep it here, ready to show a friend.
        </EmptyState>
      ) : (
        <>
          {filtering && (
            <div className="chips" role="group" aria-label="Show saved claims by evidence rating">
              <button type="button" aria-pressed={!levels.includes(level)} onClick={() => pick(null)}>All <b>{saved.length}</b></button>
              {levels.map((l) => (
                <button key={l} type="button" aria-pressed={level === l} onClick={() => pick(level === l ? null : l)}>
                  <span className={`level-${l}`} style={{ display: "inline-flex", color: level === l ? "inherit" : "var(--lv)" }}><LevelIcon level={l} /></span>
                  {EVIDENCE_LEVELS[l].label} <b>{saved.filter((t) => t.verdict === l).length}</b>
                </button>
              ))}
            </div>
          )}
          <ul className="claim-grid">
            {shown.map((t) => <li key={t.id}><ClaimCard topic={t} onOpen={onOpenTopic} saved onToggleSave={onToggleSave} /></li>)}
          </ul>
        </>
      )}

      {user && saved.length > 0 && <p className="meta" style={{ margin: "20px 0 0" }}>Saved to your account, so they show up on all your devices.</p>}
      {accountsEnabled && !user && (
        <button type="button" className="card quiet-link" onClick={onGoToAccount}>
          <span style={{ flex: 1 }}><strong>Keep these on all your devices</strong><span>Right now they're only on this one. Sign in to keep them everywhere.</span></span>
          <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

function History({ topics, onOpenTopic, onSearch }) {
  const [searches, setSearches] = useState(readSearches);
  const opened = readActivity().claims.map((id) => topics.find((t) => t.id === id)).filter(Boolean).reverse().slice(0, OPENED_SHOWN);
  return (
    <>
      <section aria-labelledby="searches-title" className="page-section">
        <h2 id="searches-title">Searches</h2>
        <p className="section-note">Kept only on this device. Signing out clears them.</p>
        {searches.length === 0 ? (
          <p className="empty-note">Nothing yet. Claims you look up in Fact Check show up here.</p>
        ) : (
          <>
            <ul className="question-list">
              {searches.map((s) => (
                <li key={s.text}>
                  <button onClick={() => onSearch(s.text)}>{s.text}<span className="meta" style={{ flexShrink: 0 }}>{shortDate(s.at)}</span></button>
                  <button className="icon-button" aria-label={`Remove search: ${s.text}`} onClick={() => setSearches(removeSearch(s.text))}><X size={16} aria-hidden="true" /></button>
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

export default function SavedScreen({ topics, onOpenTopic, onSearch, ...saves }) {
  const [tab, setTab] = useState(lastTab);
  const pick = (id) => { lastTab = id; setTab(id); };
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id;
    pick(next);
    document.getElementById(`saved-tab-${next}`)?.focus();
  };
  return (
    <div className="page" style={{ "--column": "860px" }}>
      <ScreenTitle title="Saved" subtitle="Your claims, your searches and how you're doing." />
      <div role="tablist" aria-label="Saved" className="segments" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button key={t.id} id={`saved-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="saved-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="saved-panel" key={tab} className="appear" role="tabpanel" aria-labelledby={`saved-tab-${tab}`}>
        {tab === "saved" && <SavedClaims topics={topics} onOpenTopic={onOpenTopic} {...saves} />}
        {tab === "history" && <History topics={topics} onOpenTopic={onOpenTopic} onSearch={onSearch} />}
        {tab === "progress" && <ProgressCard topics={topics} onOpenTopic={onOpenTopic} />}
      </div>
    </div>
  );
}
