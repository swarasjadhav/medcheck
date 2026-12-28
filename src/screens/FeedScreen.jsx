// Feed: the home page. One claim fills the screen, and a swipe up brings the next. Search and the
// topics are one tap away, on Fact Check, so they never get in the way of swiping.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, ArrowUp, ChevronDown, ChevronUp, CirclePlus, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { EVIDENCE_LEVELS } from "../evidence-levels.js";
import DailyMyth, { mythAnsweredToday } from "../DailyMyth.jsx";
import { TOPIC_LOOKS } from "../Topics.jsx";
import { categoriesOf, groupByCategory } from "../lib/categories.js";
import { dailyMyth, localDay } from "../lib/daily-myth.js";
import { readActivity } from "../lib/activity.js";
import { feedSlides, MYTH_AFTER } from "../lib/feed.js";
import { orderFeed, readInterests } from "../lib/interests.js";
import { InterestSheet } from "../InterestPicker.jsx";
import { isFairQuestion } from "../lib/quiz.js";
import { LevelIcon, LevelSteps, ReviewedBy, SaveButton, ShareButton } from "../ui.jsx";

// Kept outside the component, so Back from a claim returns to the same card and topic. `card` is the
// card on screen, or null at the start.
const START = { category: null, level: null, card: null };
let last = { ...START };
// What had been read when the Feed was started. Kept still while swiping, so opening a claim and coming
// back doesn't move the cards around. Tapping Feed again starts over with the latest.
let readBefore = null;
const listeners = new Set();
/** Tapping Feed while on it starts it over. */
export function resetFeed() {
  last = { ...START };
  readBefore = null;
  listeners.forEach((f) => f());
}

/** Show only one topic, one rating, or both, the next time the Feed opens. */
export function showInFeed({ category = null, level = null }) {
  last = { ...START, category, level };
}

const keyOf = (slide) => slide.topic?.id ?? slide.kind;

function Slide({ label, children, className = "", style }) {
  return <article className={`slide ${className}`} aria-label={label} style={style}><div className="slide-card">{children}</div></article>;
}

function ClaimSlide({ topic, place, total, category, first, onOpen, saved, onToggleSave }) {
  const label = EVIDENCE_LEVELS[topic.verdict].label;
  const { Icon, hue } = TOPIC_LOOKS[category?.id] ?? TOPIC_LOOKS.all;
  return (
    <Slide label={`Claim ${place} of ${total}`} className={`level-${topic.verdict}`} style={{ "--hue": hue }}>
      <div className="slide-body">
        <p className="slide-topic"><Icon size={16} aria-hidden="true" />{category?.label ?? "Health claim"}</p>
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

export default function FeedScreen({ topics, onOpenTopic, onBrowse, isSaved, onToggleSave, onAddClaim }) {
  const [view, setView] = useState(last);
  const [at, setAt] = useState(0); // the card on screen
  const scroller = useRef(null);
  const change = (part) => setView((last = { ...last, ...part }));

  // Once today's myth is answered it stays only until the Feed is left, so the answer can be read.
  const [mythDone, setMythDone] = useState(() => mythAnsweredToday(topics));
  const groups = useMemo(() => groupByCategory(topics), [topics]);
  const mythTopics = useMemo(() => topics.filter(isFairQuestion), [topics]);
  const picked = groups.find((g) => g.id === view.category);
  const [interests, setInterests] = useState(readInterests);
  const [picking, setPicking] = useState(false);
  const filtered = Boolean(picked || view.level);
  const slides = useMemo(() => {
    const claims = (picked ? picked.claims : topics).filter((t) => !view.level || t.verdict === view.level);
    readBefore ??= readActivity().claims;
    return feedSlides(orderFeed(claims, { interests, read: readBefore, day: localDay() }), filtered ? null : dailyMyth(mythTopics)?.topic, mythDone);
  }, [topics, picked, view, filtered, mythDone, mythTopics, interests]);
  const total = slides.filter((s) => s.kind === "claim").length;

  useEffect(() => {
    const reset = () => { setView(last); setInterests(readInterests()); setMythDone(mythAnsweredToday(topics)); scroller.current?.scrollTo({ top: 0, behavior: "smooth" }); };
    listeners.add(reset);
    return () => listeners.delete(reset);
  }, [topics]);
  // Stay on the same card when coming back from a claim or from search, and when the newest claims
  // arrive and change the order. Someone still at the start stays at the start.
  useLayoutEffect(() => {
    if (!scroller.current) return;
    let i = last.card ? slides.findIndex((s) => keyOf(s) === last.card) : 0;
    if (i < 0 && last.card === "myth") i = MYTH_AFTER; // answered and gone: the claim now in its place
    scroller.current.children[Math.max(i, 0)]?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [slides]);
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
  }, [slides]);

  const step = (by) => scroller.current?.querySelectorAll(".slide")[at + by]?.scrollIntoView({ behavior: "smooth", block: "start" });
  const showAll = () => change({ category: null, level: null, card: null });
  const showing = [picked?.label, view.level && EVIDENCE_LEVELS[view.level].label].filter(Boolean).join(": ");
  let place = 0;
  return (
    <div className="feed">
      <h1 className="sr-only">Health claims and how strong the evidence is</h1>
      <div className="feed-bar">
        <button type="button" className="feed-find" onClick={onBrowse}><Search size={17} aria-hidden="true" /> {filtered ? "Search" : "Search or pick a topic"}</button>
        {filtered && <button type="button" className="feed-filter" onClick={showAll} aria-label={`Showing ${showing}. Show all claims`}><span>{showing}</span> <X size={15} aria-hidden="true" /></button>}
        {!filtered && <button type="button" className="feed-interests" onClick={() => setPicking(true)} aria-label={interests.length ? `Your interests: ${interests.length} picked. Change them` : "Pick your interests"}><SlidersHorizontal size={18} aria-hidden="true" /></button>}
      </div>
      <div className="feed-scroller" ref={scroller} tabIndex={0} role="region" aria-label="Claims, one at a time">
        {slides.map((s, i) => {
          if (s.kind === "myth") return <Slide key="myth" label="Today's myth check"><DailyMyth topics={mythTopics} onOpenTopic={onOpenTopic} /></Slide>;
          if (s.kind === "end") {
            return (
              <Slide key="end" label="The end">
                <div className="slide-body">
                  <h2>That's every claim{filtered ? " here" : " we've checked"}.</h2>
                  <p className="slide-short">Heard something else? Search for it, or send it to our team to check.</p>
                  <button type="button" className="slide-open" onClick={onBrowse}><Search size={17} aria-hidden="true" /> Search or pick a topic</button>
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
      {picking && <InterestSheet onClose={() => setPicking(false)} onSaved={resetFeed} />}
      <div className="feed-arrows">
        <button type="button" className="icon-button" aria-label="Previous claim" disabled={at <= 0} onClick={() => step(-1)}><ChevronUp size={22} aria-hidden="true" /></button>
        <button type="button" className="icon-button" aria-label="Next claim" disabled={at >= slides.length - 1} onClick={() => step(1)}><ChevronDown size={22} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
