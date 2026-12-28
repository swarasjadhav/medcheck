// Feed: the home page. Search, today's myth, topics to browse, and every checked claim as a card.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Apple, Bone, ChevronRight, CupSoda, Eye, Leaf, Moon, SearchX, Syringe, Thermometer, TrendingUp, X } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_ORDER } from "../evidence-levels.js";
import DailyMyth from "../DailyMyth.jsx";
import SearchBox from "../SearchBox.jsx";
import { groupByCategory } from "../lib/categories.js";
import { dailyMyth } from "../lib/daily-myth.js";
import { isFairQuestion } from "../lib/quiz.js";
import { COLORS, ClaimCard, EmptyState, LevelIcon, secondaryButton } from "../ui.jsx";

const ICONS = { food: Apple, drinks: CupSoda, vitamins: Leaf, colds: Thermometer, medicine: Syringe, eyes: Eye, mind: Moon, body: Bone };
const CARDS_AT_ONCE = 12;
const MYTH_AFTER = 2; // on phones today's myth sits after this many cards, so claims come first

// Kept outside the component, so Back from a claim returns to the same topic, filter and place.
const START = { category: null, level: null, shown: CARDS_AT_ONCE, scroll: 0 };
let last = { ...START };
const listeners = new Set();
/** Tapping Feed while on it starts it over. */
export function resetFeed() {
  last = { ...START };
  listeners.forEach((f) => f());
}

/** True when there's room for today's myth beside the search (the same width as .feed-top in index.css). */
function useWide() {
  const [query] = useState(() => window.matchMedia("(min-width: 960px)"));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return wide;
}

export default function FeedScreen({ topics, onOpenTopic, onSearch, isSaved, onToggleSave, onOpenNew }) {
  const [view, setView] = useState(last);
  const [text, setText] = useState("");
  const wide = useWide();
  const page = useRef(null);
  const change = (part) => setView((v) => (last = { ...v, scroll: last.scroll, shown: CARDS_AT_ONCE, ...part }));
  useLayoutEffect(() => {
    page.current.scrollTop = last.scroll;
    const reset = () => setView(last);
    listeners.add(reset);
    return () => listeners.delete(reset);
  }, []);

  const groups = useMemo(() => groupByCategory(topics), [topics]);
  const mythTopics = useMemo(() => topics.filter(isFairQuestion), [topics]);
  const category = groups.find((g) => g.id === view.category);
  // Today's myth would be given away by its own card, so on the full list that card goes last.
  const myth = useMemo(() => dailyMyth(mythTopics)?.topic, [mythTopics]);
  const inTopic = category ? category.claims : [...topics.filter((t) => t !== myth), ...(myth ? [myth] : [])];
  const claims = view.level ? inTopic.filter((t) => t.verdict === view.level) : inTopic;
  const left = claims.length - view.shown;

  const mythCard = <DailyMyth topics={mythTopics} onOpenTopic={onOpenTopic} />;
  const mythInList = !wide && !view.category && !view.level;

  return (
    <div className="page wide" ref={page} onScroll={(e) => { last = { ...last, scroll: e.currentTarget.scrollTop }; }}>
      <div className="feed-top">
        <div>
          <header className="page-head">
            <h1>What does the evidence say?</h1>
            <p>Popular health claims, and how strong the research behind them is.</p>
          </header>
          <SearchBox id="feed-search" value={text} onChange={setText} onSubmit={() => text.trim() && onSearch(text)} placeholder="Look up a health claim" />
        </div>
        {wide && mythCard}
        <section aria-labelledby="topics-title" className="topics" style={{ minWidth: 0 }}>
          <div className="section-row"><h2 id="topics-title">Browse by topic</h2></div>
          <div className="topic-grid">
            {groups.map((g) => {
              const Icon = ICONS[g.id];
              const on = g.id === view.category;
              return (
                <button key={g.id} type="button" className="topic-tile" aria-pressed={on} onClick={() => change({ category: on ? null : g.id, level: null })}>
                  <span className="topic-icon"><Icon size={19} strokeWidth={1.9} aria-hidden="true" /></span>
                  <span>{g.label}<small>{g.claims.length} {g.claims.length === 1 ? "claim" : "claims"}</small></span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <section aria-labelledby="claims-title">
        <div className="section-row">
          <h2 id="claims-title">{category ? category.label : "Checked claims"}</h2>
          {category && <button type="button" className="text-button" onClick={() => change({ category: null, level: null })}><X size={15} aria-hidden="true" /> All topics</button>}
        </div>
        <div className="chips" role="group" aria-label="Show claims by evidence rating">
          <button type="button" aria-pressed={!view.level} onClick={() => change({ level: null })}>All <b>{inTopic.length}</b></button>
          {LEVEL_ORDER.map((level) => {
            const count = inTopic.filter((t) => t.verdict === level).length;
            if (!count) return null;
            return (
              <button key={level} type="button" aria-pressed={view.level === level} onClick={() => change({ level: view.level === level ? null : level })}>
                <span className={`level-${level}`} style={{ display: "inline-flex", color: view.level === level ? "inherit" : "var(--lv)" }}><LevelIcon level={level} /></span>
                {EVIDENCE_LEVELS[level].label} <b>{count}</b>
              </button>
            );
          })}
        </div>
        {claims.length === 0 ? (
          <EmptyState icon={SearchX} title="No claims here yet" action={<button type="button" style={secondaryButton} onClick={() => change({ category: null, level: null })}>Show all claims</button>}>
            Our team hasn't checked a claim like this yet.
          </EmptyState>
        ) : (
          <ul className="claim-grid appear" key={`${view.category}-${view.level}`}>
            {claims.slice(0, view.shown).map((t, i) => (
              <React.Fragment key={t.id}>
                {mythInList && i === MYTH_AFTER && <li className="across">{mythCard}</li>}
                <li><ClaimCard topic={t} onOpen={onOpenTopic} saved={isSaved(t.id)} onToggleSave={onToggleSave} /></li>
              </React.Fragment>
            ))}
          </ul>
        )}
        {left > 0 && (
          <div style={{ textAlign: "center", marginTop: 20 }}>
            <button type="button" style={secondaryButton} onClick={() => change({ shown: view.shown + CARDS_AT_ONCE })}>Show {Math.min(left, CARDS_AT_ONCE)} more</button>
          </div>
        )}
      </section>

      <button type="button" className="card quiet-link" onClick={onOpenNew}>
        <TrendingUp size={20} color={COLORS.primary} aria-hidden="true" />
        <span style={{ flex: 1 }}><strong>What's new in the evidence</strong><span>Newly checked claims, recent studies and ratings that changed.</span></span>
        <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />
      </button>
    </div>
  );
}
