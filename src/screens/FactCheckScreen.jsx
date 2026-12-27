// Check: the home page. Look up any health claim: first in the claims MedCheck has rated, then in the
// research databases. Everything here works with AI off; the screenshot checker, Ask and adding a
// claim only show when it's on.
import React, { useEffect, useMemo, useRef, useState } from "react";
import SubmitClaim from "../SubmitClaim.jsx";
import { ArrowRight, ArrowUpRight, ClipboardPaste, ExternalLink, Lightbulb, Phone, Search, X } from "lucide-react";
import { sameClaims, searchTopics } from "../lib/search.js";
import { COLORS, SANS, SERIF, ClaimRow, SectionLabel, primaryButton, secondaryButton } from "../ui.jsx";
import { requestClaim } from "../lib/reports.js";
import { useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { ScholarLink } from "../ResearchDetails.jsx";
import ResearchSummary from "../ResearchSummary.jsx";
import Waves from "../Waves.jsx";
import { ASSISTANT_NAME } from "../lib/assistant.js";
import { newestClaims, shortDate } from "../lib/radar.js";
import { addSearch, clearSearches, readSearches } from "../lib/recent-searches.js";
import { MAX_SEARCH, isLink, tidyPaste } from "../lib/search-input.js";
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

function NotReviewedCard({ query, searchNow, closeOnly, aiOn, user, onGoToAccount, topics, onOpenTopic, onClaimsAdded }) {
  return (
    <div
      style={{
        fontFamily: SANS,
        color: COLORS.muted,
        fontSize: 14,
        lineHeight: 1.6,
        marginBottom: 16,
      }}
    >
      <h2 style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 700, letterSpacing: -0.7, color: COLORS.dark, margin: "0 0 6px" }}>
        What the research says
      </h2>
      <p style={{ margin: "0 0 18px", fontSize: 14.5 }}>The MedCheck team hasn't reviewed this claim yet, so there's no rating. You can see what trusted health sources have on it.</p>
      <ResearchSummary query={query} searchNow={searchNow} user={user} aiOn={aiOn} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: COLORS.dark, marginBottom: 6 }}>
        <Lightbulb size={15} aria-hidden="true" /> Check it yourself
      </div>
      <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
        {CHECK_IT_YOURSELF.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
      <a
        href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(query.trim())}`}
        target="_blank"
        rel="noreferrer"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, color: COLORS.teal, fontWeight: 600 }}
      >
        Search PubMed for it <ExternalLink size={14} aria-hidden="true" />
        <span className="sr-only">(opens in a new window)</span>
      </a>
      <div><ScholarLink claim={query} /></div>
      <AskTheTeam query={query} />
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

/** Below the search box before anyone has typed. */
function Start({ topics, onOpenTopic, onPick }) {
  const [searches, setSearches] = useState(readSearches);
  const [all, setAll] = useState(false);
  const recent = useMemo(() => newestClaims(topics).slice(0, RECENT_SHOWN), [topics]);
  // The claims built into the app have no dates, so offline there may be no "recent" ones.
  const some = recent.length ? recent : topics.slice(0, RECENT_SHOWN).map((topic) => ({ topic }));
  return (
    <>
      {searches.length > 0 && (
        <section aria-labelledby="recent-title" className="page-section">
          <h2 id="recent-title">Your recent searches</h2>
          <Questions list={searches.slice(0, RECENT_SHOWN).map((s) => s.text)} onPick={onPick} />
          <button type="button" className="text-button" onClick={() => setSearches(clearSearches())}>Clear</button>
        </section>
      )}
      <section aria-labelledby="common-title" className="page-section">
        <h2 id="common-title">Common questions</h2>
        <Questions list={COMMON_QUESTIONS} onPick={onPick} />
      </section>
      <section aria-labelledby="checked-title" className="page-section">
        <h2 id="checked-title">{all ? `All ${topics.length} checked claims` : recent.length ? "Recently checked" : "Checked claims"}</h2>
        {all
          ? topics.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />)
          : some.map(({ topic, at }) => <ClaimRow key={topic.id} topic={topic} onOpen={onOpenTopic} note={at && shortDate(at)} />)}
        {!all && <button type="button" className="text-button" onClick={() => setAll(true)}>Browse all {topics.length} checked claims</button>}
      </section>
    </>
  );
}

export default function FactCheckScreen({ topics, onOpenTopic, user = null, onGoToAccount, query, onQuery, asked, onSearch, onAsk, onClaimsAdded }) {
  const aiOn = useAiAnswersOn();
  const input = useRef(null);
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

  const nothingFound = searched && results.length === 0;
  const remember = () => { if (searched && !crisis) addSearch(text); };
  useEffect(() => {
    const timer = setTimeout(remember, REMEMBER_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, searched, crisis]);

  const open = (topic) => { remember(); onOpenTopic(topic); };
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

  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg, fontFamily: SANS }}>
      <div style={{ padding: "0 20px" }}>
        {!text && (
          <div className="check-hero">
            <Waves />
            <h1>Check a claim</h1>
            <p>What does the research actually say?</p>
          </div>
        )}
        {text && <h1 className="sr-only">Check a claim</h1>}
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (text) onSearch(text); remember(); input.current?.blur(); }} style={{ paddingTop: text ? 12 : 0 }}>
          <label htmlFor="claim-search" className="sr-only">Search health claims</label>
          <div className="search-box">
            <Search size={19} color={COLORS.muted} aria-hidden="true" style={{ flexShrink: 0 }} />
            <input
              id="claim-search"
              ref={input}
              type="search"
              value={query}
              maxLength={MAX_SEARCH}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="Type a health claim"
              autoComplete="off"
              enterKeyHint="search"
            />
            {text && (
              <button type="button" aria-label="Clear search" onClick={() => { onQuery(""); input.current?.focus(); }} style={{ width: 44, height: 44, flexShrink: 0, border: "none", background: "none", color: COLORS.muted, cursor: "pointer" }}>
                <X size={18} aria-hidden="true" />
              </button>
            )}
            <button type="submit" aria-label="Check this claim" style={{ ...primaryButton, width: 48, height: 48, padding: 0, flexShrink: 0 }}>
              <ArrowRight size={20} aria-hidden="true" />
            </button>
          </div>
        </form>
        {(aiOn || (canPaste && !text)) && (
          <div className="search-tools">
            {canPaste && !text && (
              <button type="button" style={secondaryButton} onClick={paste}><ClipboardPaste size={15} aria-hidden="true" /> Paste text</button>
            )}
            {aiOn && <ScreenshotCheck aiOn user={user} onGoToAccount={onGoToAccount} onPick={onQuery} />}
          </div>
        )}
        {pasteNote && <p role="status" style={{ margin: "8px 0 0", fontSize: 13.5, color: COLORS.muted }}>{pasteNote}</p>}
      </div>

      <div style={{ padding: "28px 20px 24px" }}>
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
          <p role="status" style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: COLORS.body }}>
            MedCheck can't open links yet. Type or paste what the post or page claims, and we'll look that up.
          </p>
        )}
        {!text && <Start topics={topics} onOpenTopic={onOpenTopic} onPick={onSearch} />}
        {!crisis && (nothingFound || closeOnly) && <NotReviewedCard query={query} searchNow={asked === text} closeOnly={closeOnly} aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />}
        {searched && results.length > 0 && !closeOnly && <SectionLabel>Claims we've checked</SectionLabel>}
        {/* Loosely similar claims answer a different question, so they're left out. */}
        {(closeOnly ? [] : results).map((t) => (
          <ClaimRow key={t.id} topic={t} onOpen={open} />
        ))}
        {aiOn && (
          <>
            <button type="button" className="text-button" onClick={onAsk}>Ask {ASSISTANT_NAME} a question instead</button>
            <SubmitClaim aiOn user={user} onGoToAccount={onGoToAccount} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />
          </>
        )}
      </div>
    </div>
  );
}
