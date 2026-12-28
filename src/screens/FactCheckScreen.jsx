// Fact Check: search, or pick a topic to browse. A search looks first in the claims MedCheck has rated, then in the research
// databases. Everything here works with AI off; the screenshot checker and Ask
// only show when it's on.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BadgeCheck, BookOpen, Bot, ChevronRight, ClipboardPaste, ExternalLink, FileQuestion, Lightbulb, Phone, Plus, TrendingUp } from "lucide-react";
import { sameClaims, searchTopics } from "../lib/search.js";
import { COLORS, ClaimCard, ClaimRow, secondaryButton } from "../ui.jsx";
import SearchBox from "../SearchBox.jsx";
import { TopicClaims, TopicTiles } from "../Topics.jsx";
import { requestClaim } from "../lib/reports.js";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { ScholarLink } from "../ResearchDetails.jsx";
import ResearchSummary from "../ResearchSummary.jsx";
import { ASSISTANT_NAME } from "../lib/assistant.js";
import { addSearch, clearSearches, readSearches } from "../lib/recent-searches.js";
import { isLink, tidyPaste } from "../lib/search-input.js";
import { smallTalk } from "../lib/small-talk.js";

// Two of these are claims we've rated and two search the databases, so both kinds of answer get seen.
const COMMON_QUESTIONS = [
  "Does coffee stain your teeth?",
  "Does vitamin C prevent colds?",
  "Does sugar make kids hyperactive?",
  "Does creatine cause hair loss?",
];
const RECENT_SHOWN = 3;
const REMEMBER_AFTER_MS = 2000; // a search counts once typing has stopped this long

// Shown when we haven't reviewed a claim, so people can check it themselves.
const CHECK_IT_YOURSELF = [
  "Who is making the claim, and are they selling something?",
  "Does it link to a study, or just to another post?",
  "Is it one small study, or a review of many studies?",
  "Was it tested in people, or only in animals or cells?",
];

function AskTheTeam({ query }) {
  const [state, setState] = React.useState({ step: "idle" });
  if (!query || query.trim().length < 5) return null;
  const send = async () => {
    setState({ step: "sending" });
    try {
      await requestClaim(query.slice(0, 200));
      setState({ step: "sent" });
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };
  if (state.step === "sent") return <p role="status" style={{ margin: "12px 0 0" }}>Thanks. We've added it to the list of claims to check.</p>;
  return (
    <div style={{ marginTop: 12 }}>
      <button onClick={send} disabled={state.step === "sending"} style={secondaryButton}>
        {state.step === "sending" ? "Sending…" : "Ask the team to check this claim"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

/** Opens "Add a claim", with what was searched for already filled in. */
function AddClaimCard({ query = "", onAddClaim }) {
  return (
    <button type="button" className="card add-claim-card" onClick={() => onAddClaim(query)}>
      <span className="status-icon"><Plus size={21} strokeWidth={2.1} aria-hidden="true" /></span>
      <span>
        <b>{query ? "Know the evidence? Add this claim" : "Add a claim"}</b>
        <span>Send it to our team with your rating and sources.</span>
      </span>
      <ArrowUpRight size={18} aria-hidden="true" />
    </button>
  );
}

function NotReviewedCard({ onAddClaim, query, searchNow, closeOnly, aiOn, user, onGoToAccount, topics, onOpenTopic, onClaimsAdded }) {
  return (
    <div className="appear" style={{ color: COLORS.muted, fontSize: 14.5, lineHeight: 1.6, marginBottom: 16 }}>
      <div className="card status">
        <span className="status-icon"><FileQuestion size={21} strokeWidth={1.9} aria-hidden="true" /></span>
        <div>
          <h2>Not rated yet</h2>
          <p>Our team hasn't checked this claim, so there's no evidence rating. Here's where to read about it.</p>
        </div>
      </div>
      {/* An AI summary, when there is one, goes first in here, above the articles. */}
      <ResearchSummary query={query} searchNow={searchNow} user={user} aiOn={aiOn} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />
      <AskTheTeam query={query} />
      <AddClaimCard query={query.trim()} onAddClaim={onAddClaim} />
      <details className="tips">
        <summary><Lightbulb size={15} aria-hidden="true" /> Check it yourself</summary>
        <ul>
          {CHECK_IT_YOURSELF.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
        <a
          href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(query.trim())}`}
          target="_blank"
          rel="noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: COLORS.teal, fontWeight: 600, minHeight: 44 }}
        >
          Search PubMed for it <ExternalLink size={14} aria-hidden="true" />
          <span className="sr-only">(opens in a new window)</span>
        </a>
        <div><ScholarLink claim={query} /></div>
      </details>
    </div>
  );
}

function Questions({ list, onPick }) {
  return (
    <ul className="question-list">
      {list.map((q) => (
        <li key={q}><button type="button" onClick={() => onPick(q)}>{q}<ArrowUpRight size={16} aria-hidden="true" /></button></li>
      ))}
    </ul>
  );
}

/** Who stands behind each kind of answer, so an AI's words are never mistaken for the team's. */
function WhoSaysSo() {
  const aiOn = useAiAnswersOn();
  return (
    <section aria-labelledby="who-title" className="page-section">
      <h2 id="who-title">Know who you're hearing from</h2>
      <div className="card who">
        <div><span className="tag team"><BadgeCheck size={16} aria-hidden="true" /> Team reviewed</span><p>Our team checked the sources and gave it a rating.</p></div>
        <div><span className="ai-tag"><Bot size={14} aria-hidden="true" /> {aiOn ? "Written by AI" : "Summarized by AI"}</span><p>{aiOn ? "An AI wrote it from the sources. No person has checked it yet." : "An AI wrote it from the sources, and our team chose to add it. No one has checked it line by line."}</p></div>
        <div><span className="tag"><BookOpen size={15} aria-hidden="true" /> Articles</span><p>Links straight to the studies and health sites. No rating.</p></div>
      </div>
    </section>
  );
}

/** Below the search box before anyone has typed. */
function Start({ topics, onPickTopic, onPick, onAddClaim, onOpenNew }) {
  const [searches, setSearches] = useState(readSearches);
  return (
    <>
      <TopicTiles topics={topics} onPick={onPickTopic} />
      {searches.length > 0 && (
        <section aria-labelledby="recent-title" className="page-section">
          <div className="section-row">
            <h2 id="recent-title">Your recent searches</h2>
            <button type="button" className="text-button" onClick={() => setSearches(clearSearches())}>Clear</button>
          </div>
          <Questions list={searches.slice(0, RECENT_SHOWN).map((s) => s.text)} onPick={onPick} />
        </section>
      )}
      <section aria-labelledby="common-title" className="page-section">
        <h2 id="common-title">Common questions</h2>
        <Questions list={COMMON_QUESTIONS} onPick={onPick} />
      </section>
      <AddClaimCard onAddClaim={onAddClaim} />
      <button type="button" className="card quiet-link" onClick={onOpenNew}>
        <TrendingUp size={20} color={COLORS.primary} aria-hidden="true" />
        <span style={{ flex: 1 }}><strong>What's new in the evidence</strong><span>Newly checked claims, recent studies and ratings that changed.</span></span>
        <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />
      </button>
      <WhoSaysSo />
    </>
  );
}

let topicScroll = 0; // how far down a topic's list was, so Back from a claim returns there

export default function FactCheckScreen({ topics, onOpenTopic, user = null, onGoToAccount, query, onQuery, asked, onSearch, onAsk, onClaimsAdded, isSaved, onToggleSave, onAddClaim, onOpenNew, browse, onBrowse, onSwipe }) {
  const page = useRef(null);
  const aiOn = useAiAnswersOn();
  const [pasteNote, setPasteNote] = useState("");

  const text = query.trim();
  // Someone in danger gets the emergency numbers before anything else, the same as in Ask.
  const crisis = useMemo(() => {
    const talk = text ? smallTalk(text) : null;
    return talk?.kind === "crisis" ? talk.text : "";
  }, [text]);
  const link = isLink(text);

  const { results, closeOnly, searched } = useMemo(() => {
    if (!text || link) return { results: [], closeOnly: false, searched: false };
    const found = searchTopics(topics, text);
    // A question of two or more words that isn't really the same claim as any we have ("does
    // orange juice make you orange") gets the research search instead of loosely similar claims.
    const notTheSame = found.queryWords.length >= 2 && sameClaims(topics, text).length === 0;
    return { ...found, closeOnly: found.closeOnly || (found.results.length > 0 && notTheSame), searched: true };
  }, [text, link, topics]);

  // The same claim as one we've rated: it's the answer, so it shows as a full card above the others.
  const answer = useMemo(() => {
    const same = searched ? sameClaims(topics, text) : [];
    return results.find((t) => same.some((x) => x.id === t.id)) || null;
  }, [searched, results, topics, text]);
  const others = results.filter((t) => t !== answer);

  const nothingFound = searched && results.length === 0;
  const remember = () => { if (searched && !crisis) addSearch(text); };
  useEffect(() => {
    const timer = setTimeout(remember, REMEMBER_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, searched, crisis]);

  const open = (topic) => { remember(); onOpenTopic(topic); };
  // `browse` is the topic that's open: { id, level }, or null. Opening or closing one starts at the top.
  const openBrowse = (view) => { topicScroll = 0; onBrowse(view); page.current.scrollTop = 0; };
  useLayoutEffect(() => { if (browse && page.current) page.current.scrollTop = topicScroll; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const canPaste = typeof navigator !== "undefined" && Boolean(navigator.clipboard?.readText);
  const paste = async () => {
    setPasteNote("");
    try {
      const pasted = tidyPaste(await navigator.clipboard.readText());
      if (pasted) onQuery(pasted);
      else setPasteNote("There's no text to paste. Copy the claim first.");
    } catch {
      setPasteNote("Your browser didn't allow pasting here. Press and hold in the search box instead.");
    }
  };

  if (browse && !text) {
    return (
      <div className="page" ref={page} onScroll={(e) => { topicScroll = e.currentTarget.scrollTop; }}>
        <TopicClaims topics={topics} view={browse} onChange={onBrowse} onClose={() => openBrowse(null)} onSwipe={onSwipe} onOpen={onOpenTopic} isSaved={isSaved} onToggleSave={onToggleSave} />
      </div>
    );
  }

  return (
    <div className="page" ref={page}>
      <section className="deep check-panel">
        <h1>Fact check a claim</h1>
        <p>Heard it online or from a friend? See what the research says.</p>
        <SearchBox id="claim-search" value={query} onChange={onQuery} onSubmit={() => { if (text) onSearch(text); remember(); }} />
        {(aiOn || (canPaste && !text)) && (
          <div className="search-tools">
            {canPaste && !text && <button type="button" className="ghost" onClick={paste}><ClipboardPaste size={16} aria-hidden="true" /> Paste text</button>}
            {aiOn && <ScreenshotCheck aiOn user={user} onGoToAccount={onGoToAccount} onPick={onQuery} />}
          </div>
        )}
        {pasteNote && <p role="status" style={{ margin: "10px 0 0", fontSize: 14, color: "var(--c-deep-muted)" }}>{pasteNote}</p>}
      </section>

      <div>
        <p role="status" aria-live="polite" className="sr-only">
          {searched ? (nothingFound || closeOnly ? "No reviewed claims match." : `${results.length} checked ${results.length === 1 ? "claim" : "claims"} found.`) : ""}
        </p>
        {crisis && (
          <div role="alert" style={{ margin: "0 0 20px", padding: "16px 18px", borderRadius: 14, background: COLORS.warnBg, border: `1px solid ${COLORS.warnLine}`, color: COLORS.warnText, fontSize: 15, lineHeight: 1.55 }}>
            <p style={{ margin: "0 0 12px" }}>{crisis}</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {["988", "911"].map((n) => <a key={n} href={`tel:${n}`} style={{ ...secondaryButton, textDecoration: "none" }}><Phone size={15} aria-hidden="true" /> Call {n}</a>)}
            </div>
          </div>
        )}
        {link && (
          <p role="status" className="empty-note">
            MedCheck can't open links yet. Type or paste what the post or page claims, and we'll look that up.
          </p>
        )}
        {!text && <Start topics={topics} onPickTopic={(id) => openBrowse({ id, level: null })} onOpenNew={onOpenNew} onPick={onSearch} onAddClaim={onAddClaim} />}
        {!crisis && (nothingFound || closeOnly) && <NotReviewedCard onAddClaim={onAddClaim} query={query} searchNow={asked === text} closeOnly={closeOnly} aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />}
        {/* Loosely similar claims answer a different question, so they're left out. */}
        {!crisis && !closeOnly && results.length > 0 && (
          <div className="appear">
            {answer && (
              <section aria-labelledby="answer-title" className="page-section">
                <h2 id="answer-title">We've checked this one</h2>
                <div style={{ display: "flex" }}><ClaimCard topic={answer} onOpen={open} saved={isSaved(answer.id)} onToggleSave={onToggleSave} /></div>
              </section>
            )}
            {others.length > 0 && (
              <section aria-labelledby="others-title" className="page-section">
                <h2 id="others-title">{answer ? "More checked claims" : "Claims we've checked"}</h2>
                {others.map((t) => <ClaimRow key={t.id} topic={t} onOpen={open} />)}
              </section>
            )}
          </div>
        )}
        {aiOn && <button type="button" className="text-button" onClick={onAsk}>Ask {ASSISTANT_NAME} a question instead</button>}
      </div>
    </div>
  );
}
