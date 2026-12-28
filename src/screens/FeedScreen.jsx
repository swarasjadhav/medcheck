// Feed: the home page. One claim fills the screen, and a swipe up brings the next. Search, the topics
// and the ratings are one tap away, on a page of their own, so they never get in the way of swiping.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Apple, ArrowRight, ArrowUp, Bone, ChevronDown, ChevronRight, ChevronUp, CirclePlus, CupSoda, Eye, Leaf, Moon, RotateCcw, Search, Syringe, Thermometer, TrendingUp, X } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_ORDER, LEVEL_THEMES } from "../evidence-levels.js";
import DailyMyth from "../DailyMyth.jsx";
import SearchBox from "../SearchBox.jsx";
import { categoriesOf, groupByCategory } from "../lib/categories.js";
import { dailyMyth } from "../lib/daily-myth.js";
import { feedSlides } from "../lib/feed.js";
import { isFairQuestion } from "../lib/quiz.js";
import { BackButton, COLORS, LevelIcon, LevelSteps, ReviewedBy, SaveButton, ShareButton } from "../ui.jsx";

const ICONS = { food: Apple, drinks: CupSoda, vitamins: Leaf, colds: Thermometer, medicine: Syringe, eyes: Eye, mind: Moon, body: Bone };

// Kept outside the component, so Back from a claim returns to the same card and topic. `card` is the
// card on screen, or null at the start.
const START = { category: null, level: null, browsing: false, card: null };
let last = { ...START };
const listeners = new Set();
/** Tapping Feed while on it starts it over. */
export function resetFeed() {
  last = { ...START };
  listeners.forEach((f) => f());
}

const keyOf = (slide) => slide.topic?.id ?? slide.kind;

function Slide({ label, children, style }) {
  return <article className="slide" aria-label={label} style={style}><div className="slide-card">{children}</div></article>;
}

function ClaimSlide({ topic, place, total, category, first, onOpen, saved, onToggleSave }) {
  const label = EVIDENCE_LEVELS[topic.verdict].label;
  const Icon = ICONS[category?.id];
  return (
    <Slide label={`Claim ${place} of ${total}`} style={{ "--glow": LEVEL_THEMES[topic.verdict].barOnDark }}>
      <div className="slide-body">
        <p className="slide-topic">{Icon && <Icon size={16} aria-hidden="true" />}{category?.label ?? "Health claim"}</p>
        <h2>{topic.claim}</h2>
        <p className="slide-rating">
          <span><LevelIcon level={topic.verdict} size={18} /><span className="sr-only">Evidence rating: </span>{label}</span>
          <LevelSteps level={topic.verdict} />
        </p>
        <p className="slide-short">{topic.short}</p>
        {topic.caution && <p className="slide-caution"><AlertTriangle size={17} aria-hidden="true" /><span><span className="sr-only">Safety warning: </span>{topic.caution}</span></p>}
        <button type="button" className="slide-open" onClick={() => onOpen(topic)}>See the evidence<span className="sr-only"> for: {topic.claim}</span> <ArrowRight size={17} aria-hidden="true" /></button>
      </div>
      <div className="slide-foot">
        <span className="slide-by"><ReviewedBy topic={topic} short /></span>
        <SaveButton topic={topic} saved={saved} onToggle={onToggleSave} rail />
        <ShareButton topic={topic} rail />
      </div>
      {first && <p className="slide-hint" aria-hidden="true"><ArrowUp size={15} /> Swipe up for the next claim</p>}
    </Slide>
  );
}

/** Search, topics and ratings. Picking one goes back to swiping, with only those claims. */
function Browse({ topics, groups, view, onPick, onClose, onSearch, onOpenNew, onAddClaim }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="page">
      <BackButton onClick={onClose} />
      <header className="page-head"><h1>Search or pick a topic</h1></header>
      <SearchBox id="feed-search" value={text} onChange={setText} onSubmit={() => text.trim() && onSearch(text)} placeholder="Look up a health claim" />
      <section aria-labelledby="topics-title" className="page-section" style={{ marginTop: 28 }}>
        <h2 id="topics-title">Topics</h2>
        <div className="topic-grid">
          {groups.map((g) => {
            const Icon = ICONS[g.id];
            return (
              <button key={g.id} type="button" className="topic-tile" aria-pressed={g.id === view.category} onClick={() => onPick({ category: g.id })}>
                <span className="topic-icon"><Icon size={19} strokeWidth={1.9} aria-hidden="true" /></span>
                <span>{g.label}<small>{g.claims.length} {g.claims.length === 1 ? "claim" : "claims"}</small></span>
              </button>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="ratings-title" className="page-section">
        <h2 id="ratings-title">Evidence ratings</h2>
        <div className="topic-grid">
          {LEVEL_ORDER.map((level) => {
            const count = topics.filter((t) => t.verdict === level).length;
            if (!count) return null;
            return (
              <button key={level} type="button" className={`topic-tile level-${level}`} aria-pressed={view.level === level} onClick={() => onPick({ level })}>
                <span className="topic-icon" style={{ background: "var(--lv-tint)", color: "var(--lv-text)" }}><LevelIcon level={level} size={19} /></span>
                <span>{EVIDENCE_LEVELS[level].label}<small>{count} {count === 1 ? "claim" : "claims"}</small></span>
              </button>
            );
          })}
        </div>
      </section>
      <button type="button" className="card quiet-link" onClick={onAddClaim}>
        <CirclePlus size={20} color={COLORS.primary} aria-hidden="true" />
        <span style={{ flex: 1 }}><strong>Add a claim</strong><span>Send one with your rating and sources. Our team checks it first.</span></span>
        <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />
      </button>
      <button type="button" className="card quiet-link" style={{ marginTop: 12 }} onClick={onOpenNew}>
        <TrendingUp size={20} color={COLORS.primary} aria-hidden="true" />
        <span style={{ flex: 1 }}><strong>What's new in the evidence</strong><span>Newly checked claims, recent studies and ratings that changed.</span></span>
        <ChevronRight size={18} color={COLORS.muted} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function FeedScreen({ topics, onOpenTopic, onSearch, isSaved, onToggleSave, onOpenNew, onAddClaim }) {
  const [view, setView] = useState(last);
  const [at, setAt] = useState(0); // the card on screen
  const scroller = useRef(null);
  const change = (part) => setView((last = { ...last, ...part }));

  const groups = useMemo(() => groupByCategory(topics), [topics]);
  const mythTopics = useMemo(() => topics.filter(isFairQuestion), [topics]);
  const picked = groups.find((g) => g.id === view.category);
  const filtered = Boolean(picked || view.level);
  const slides = useMemo(() => {
    const claims = picked ? picked.claims : view.level ? topics.filter((t) => t.verdict === view.level) : topics;
    return feedSlides(claims, filtered ? null : dailyMyth(mythTopics)?.topic);
  }, [topics, picked, view.level, filtered, mythTopics]);
  const total = slides.filter((s) => s.kind === "claim").length;

  useEffect(() => {
    const reset = () => { setView(last); scroller.current?.scrollTo({ top: 0, behavior: "smooth" }); };
    listeners.add(reset);
    return () => listeners.delete(reset);
  }, []);
  // Stay on the same card when coming back from a claim or from search, and when the newest claims
  // arrive and change the order. Someone still at the start stays at the start.
  useLayoutEffect(() => {
    if (!scroller.current) return;
    const i = last.card ? slides.findIndex((s) => keyOf(s) === last.card) : 0;
    scroller.current.children[Math.max(i, 0)]?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [slides, view.browsing]);
  // Which card is on screen, for the arrows and for coming back to it.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const cards = [...el.children].filter((c) => c.matches(".slide"));
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => { 
      if (!e.isIntersecting) return;
      const i = cards.indexOf(e.target);
      setAt(i);
      last = { ...last, card: i > 0 ? keyOf(slides[i]) : null };
    }), { root: el, threshold: 0.55 });
    cards.forEach((c) => seen.observe(c));
    return () => seen.disconnect();
  }, [slides, view.browsing]);

  if (view.browsing) {
    return <Browse topics={topics} groups={groups} view={view} onClose={() => change({ browsing: false })} onSearch={onSearch} onOpenNew={onOpenNew} onAddClaim={onAddClaim} onPick={(p) => change({ category: null, level: null, ...p, browsing: false, card: null })} />;
  }

  const step = (by) => scroller.current?.querySelectorAll(".slide")[at + by]?.scrollIntoView({ behavior: "smooth", block: "start" });
  const showAll = () => change({ category: null, level: null, card: null });
  let place = 0;
  return (
    <div className="feed">
      <h1 className="sr-only">Health claims and how strong the evidence is</h1>
      <div className="feed-bar">
        <button type="button" className="feed-find" onClick={() => change({ browsing: true })}><Search size={17} aria-hidden="true" /> {filtered ? "Search" : "Search or pick a topic"}</button>
        {filtered && <button type="button" className="feed-filter" onClick={showAll} aria-label={`Showing ${picked ? picked.label : EVIDENCE_LEVELS[view.level].label}. Show all claims`}>{picked ? picked.label : EVIDENCE_LEVELS[view.level].label} <X size={15} aria-hidden="true" /></button>}
      </div>
      <div className="feed-scroller" ref={scroller} tabIndex={0} role="region" aria-label="Claims, one at a time">
        {slides.map((s, i) => {
          if (s.kind === "myth") return <Slide key="myth" label="Today's myth check"><DailyMyth topics={mythTopics} onOpenTopic={onOpenTopic} /></Slide>;
          if (s.kind === "end") {
            return (
              <Slide key="end" label="The end">
                <div className="slide-body">
                  <h2>That's every claim{picked ? ` in ${picked.label.toLowerCase()}` : view.level ? " with this rating" : " we've checked"}.</h2>
                  <p className="slide-short">Heard something else? Search for it, or send it to our team to check.</p>
                  <button type="button" className="slide-open" onClick={() => change({ browsing: true })}><Search size={17} aria-hidden="true" /> Search or pick a topic</button>
                  <button type="button" className="slide-again" onClick={onAddClaim}><CirclePlus size={16} aria-hidden="true" /> Add a claim</button>
                  <button type="button" className="slide-again" onClick={filtered ? showAll : resetFeed}><RotateCcw size={16} aria-hidden="true" /> {filtered ? "Show all claims" : "Back to the start"}</button>
                </div>
              </Slide>
            );
          }
          place += 1;
          return <ClaimSlide key={s.topic.id} topic={s.topic} place={place} total={total} first={i === 0} category={picked ?? groups.find((g) => g.id === categoriesOf(s.topic)[0])} onOpen={onOpenTopic} saved={isSaved(s.topic.id)} onToggleSave={onToggleSave} />;
        })}
      </div>
      <div className="feed-arrows">
        <button type="button" className="icon-button" aria-label="Previous claim" disabled={at <= 0} onClick={() => step(-1)}><ChevronUp size={22} aria-hidden="true" /></button>
        <button type="button" className="icon-button" aria-label="Next claim" disabled={at >= slides.length - 1} onClick={() => step(1)}><ChevronDown size={22} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
