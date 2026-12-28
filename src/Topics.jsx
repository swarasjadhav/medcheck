// Browse by topic: the tiles under the search on Fact Check, and the list of claims each one opens.
import React from "react";
import { Apple, Bone, Brain, Cigarette, CupSoda, Dumbbell, Eye, GalleryVerticalEnd, LayoutGrid, Leaf, Moon, Smile, Sparkles, Syringe, Thermometer } from "lucide-react";
import { EVIDENCE_LEVELS, LEVEL_ORDER } from "./evidence-levels.js";
import { groupByCategory } from "./lib/categories.js";
import { BackButton, ClaimCard, LevelIcon, secondaryButton } from "./ui.jsx";

/** Each topic's icon and color, the same on its tile and on its Feed cards. `hue` is a point on the color wheel. */
export const TOPIC_LOOKS = {
  food: { Icon: Apple, hue: 24 },
  drinks: { Icon: CupSoda, hue: 196 },
  vitamins: { Icon: Leaf, hue: 140 },
  colds: { Icon: Thermometer, hue: 214 },
  medicine: { Icon: Syringe, hue: 268 },
  eyes: { Icon: Eye, hue: 178 },
  fitness: { Icon: Dumbbell, hue: 8 },
  smoking: { Icon: Cigarette, hue: 44 },
  sleep: { Icon: Moon, hue: 246 },
  mind: { Icon: Brain, hue: 282 },
  teeth: { Icon: Smile, hue: 162 },
  beauty: { Icon: Sparkles, hue: 330 },
  body: { Icon: Bone, hue: 232 },
  all: { Icon: LayoutGrid, hue: 160 },
};

export function TopicIcon({ id }) {
  const { Icon } = TOPIC_LOOKS[id];
  return <span className="topic-icon"><Icon size={20} strokeWidth={1.9} aria-hidden="true" /></span>;
}

const claimCount = (n) => `${n} ${n === 1 ? "claim" : "claims"}`;
const everything = (topics) => ({ id: "all", label: "All claims", claims: topics });

export function TopicTiles({ topics, onPick }) {
  return (
    <section aria-labelledby="topics-title" className="page-section">
      <h2 id="topics-title">Browse by topic</h2>
      <div className="topic-grid">
        {[...groupByCategory(topics), everything(topics)].map((g) => {
          const { Icon, hue } = TOPIC_LOOKS[g.id];
          return (
            <button key={g.id} type="button" className="topic-tile" style={{ "--hue": hue }} onClick={() => onPick(g.id)}>
              <span className="topic-icon"><Icon size={22} strokeWidth={1.9} aria-hidden="true" /></span>
              <span>{g.label}<small>{claimCount(g.claims.length)}</small></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** One topic's claims. `view` is { id, level }, and level is null for every rating. */
export function TopicClaims({ topics, view, onChange, onClose, onSwipe, onOpen, isSaved, onToggleSave }) {
  const group = groupByCategory(topics).find((g) => g.id === view.id) ?? everything(topics);
  const { Icon, hue } = TOPIC_LOOKS[group.id];
  const claims = group.claims.filter((t) => !view.level || t.verdict === view.level);
  return (
    <section aria-labelledby="topic-title">
      <BackButton onClick={onClose} />
      <header className="topic-head" style={{ "--hue": hue }}>
        <span className="topic-icon"><Icon size={24} strokeWidth={1.9} aria-hidden="true" /></span>
        <h1 id="topic-title">{group.label}<small>{claimCount(group.claims.length)}</small></h1>
        <button type="button" style={secondaryButton} onClick={onSwipe}><GalleryVerticalEnd size={16} aria-hidden="true" /> Swipe</button>
      </header>
      <div className="chips" role="group" aria-label="Show claims by evidence rating">
        <button type="button" aria-pressed={!view.level} onClick={() => onChange({ ...view, level: null })}>All <b>{group.claims.length}</b></button>
        {LEVEL_ORDER.map((level) => {
          const count = group.claims.filter((t) => t.verdict === level).length;
          if (!count) return null;
          const on = view.level === level;
          return (
            <button key={level} type="button" aria-pressed={on} onClick={() => onChange({ ...view, level: on ? null : level })}>
              <span className={`level-${level}`} style={{ display: "inline-flex", color: on ? "inherit" : "var(--lv)" }}><LevelIcon level={level} /></span>
              {EVIDENCE_LEVELS[level].label} <b>{count}</b>
            </button>
          );
        })}
      </div>
      <ul className="claim-grid appear" key={view.level}>
        {claims.map((t) => <li key={t.id}><ClaimCard topic={t} onOpen={onOpen} saved={isSaved(t.id)} onToggleSave={onToggleSave} /></li>)}
      </ul>
    </section>
  );
}
