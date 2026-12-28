// The parts of a claim's page that show how its rating came about: "Why this rating?", the explanation with
// its source numbers, the sources sorted by what they found, the source list, and the review record.
import React, { useState } from "react";
import { Bot, CalendarCheck, Hourglass, History, Link2, RefreshCw, Scale, Trophy, TriangleAlert, Users } from "lucide-react";
import ExplainStudy from "./ExplainStudy.jsx";
import { HistoryList } from "./ResearchDetails.jsx";
import { provenance, reviewStatus, STATUS_MEANS } from "./lib/provenance.js";
import { when } from "./lib/research-view.js";
import { authorLine } from "./lib/study-explain.js";
import { citedText, whyRating } from "./lib/why-rating.js";
import { Reference } from "./ui.jsx";

const REFERENCES_SHOWN = 5;
export const sourceId = (n) => `source-${n}`;

/** The numbers of the sources behind a sentence, as links down to them. */
function Numbers({ list, onOpen }) {
  return list.map((n) => <button key={n} type="button" className="cite" onClick={() => onOpen(n)} aria-label={`Source ${n}`}>{n}</button>);
}

export function CitedText({ topic, notes, onOpen }) {
  return <p>{citedText(topic, notes).map((part, i) => <React.Fragment key={i}>{part.text}<Numbers list={part.numbers} onOpen={onOpen} /></React.Fragment>)}</p>;
}

/** Why the claim has its rating. `evidence` is null while it loads, then the server's record or {}. */
export function WhyRating({ topic, evidence, onOpen }) {
  const why = whyRating(topic, evidence);
  const total = why.sides.reduce((n, s) => n + s.list.length, 0);
  const row = (Icon, title, text) => text && <li><Icon size={18} aria-hidden="true" /><div><h3>{title}</h3><p>{text}</p></div></li>;
  return (
    <div className="card why">
      <p className="why-lead">{why.lead}</p>
      {total > 0 && (
        <div className="why-sides">
          <div className="why-bar" aria-hidden="true">{why.sides.map((s) => <i key={s.id} className={`level-${s.level}`} style={{ flexGrow: s.list.length }} />)}</div>
          <ul>
            {why.sides.map((s) => (
              <li key={s.id} className={`level-${s.level}`}>
                <span><i aria-hidden="true" />{s.label}</span>
                <span className="why-nums"><Numbers list={s.list.map((x) => x.number)} onOpen={onOpen} /></span>
              </li>
            ))}
          </ul>
          <p className="meta">The numbers are the sources below. This isn't a vote: one careful review can outweigh several small studies.</p>
        </div>
      )}
      <ul className="why-rows">
        {row(Scale, "Do the sources agree?", why.agree)}
        {row(Trophy, "Best evidence here", why.best)}
        {row(Link2, "Link or cause?", why.links)}
        {row(TriangleAlert, "What holds it back", topic.limitations)}
        {row(RefreshCw, "What would change it", topic.wouldChange)}
      </ul>
      <p className="meta why-foot">
        {!evidence ? "Loading the notes on each source…"
          : why.hasNotes ? "Two AI readers noted what each source found, and only what both agreed on counts. Our written rules, not the AI, turned that into the rating."
          : "We don't have notes yet on which way each source points for this claim, so we won't guess. You can open and read every source below."}
      </p>
    </div>
  );
}

const POINTS = { supports: ["Points toward the claim", "strong"], against: ["Points against the claim", "contradicts"], mixed: ["Mixed results", "unclear"], unclear: ["Couldn't tell", "none"] };

/** Every source, with its authors, date and kind from PubMed, and "Explain this study". */
export function Sources({ topic, notes, studies, all, onAll, onRetry }) {
  const noted = new Map(whyRating(topic, { notes }).noted.map((n) => [n.number, n]));
  const cards = new Map((studies.list ?? []).map((s) => [s.pmid, s]));
  const numbered = topic.sources.flatMap((s, i) => (cards.has(s.pmid) ? [{ ...cards.get(s.pmid), number: i + 1 }] : []));
  const byPmid = new Map([...noted.values()].filter((n) => n.source.pmid).map((n) => [n.source.pmid, n]));
  const shown = all ? topic.sources : topic.sources.slice(0, REFERENCES_SHOWN);
  return (
    <>
      <ol className="card reference-list">
        {shown.map((s, i) => {
          const n = i + 1, card = cards.get(s.pmid), note = noted.get(n);
          const [points, level] = note ? (note.counted ? POINTS[note.finding] : ["Background, not counted", "none"]) : [];
          return (
            <Reference key={n} id={sourceId(n)} number={n} source={{ ...s, type: card?.type ?? s.type, published: card?.published }} authors={authorLine(card)}
              note={<>
                {card?.notice === "retracted" && <span className="source-warn">Withdrawn by its journal</span>}
                {points && <span className={`points level-${level}`}><i aria-hidden="true" />{points}</span>}
              </>}>
              {card && <ExplainStudy study={card} number={n} others={numbered.filter((o) => o.pmid !== s.pmid)} notes={byPmid} topic={topic} />}
            </Reference>
          );
        })}
      </ol>
      {topic.sources.length > shown.length && <button type="button" className="text-button" onClick={onAll}>Show all {topic.sources.length} sources</button>}
      {studies.step === "loading" && topic.sources.some((s) => s.pmid) && <p className="meta" role="status">Loading study details from PubMed…</p>}
      {studies.step === "error" && <p className="meta" role="alert">{studies.error} <button type="button" className="text-button" onClick={onRetry}>Try again</button></p>}
      {topic.sources.some((s) => s.pmid) && <p className="meta" style={{ margin: "10px 0 0" }}>Study details from PubMed, courtesy of the U.S. National Library of Medicine.</p>}
    </>
  );
}

/** Where the claim is in review, who wrote and checked it, when, and what changed. */
export function ReviewRecord({ topic, evidence, children }) {
  const [open, setOpen] = useState(false);
  const history = evidence?.history ?? [];
  const { status, updated } = reviewStatus(topic, history);
  const ai = provenance(topic).kind === "ai";
  const added = history.find((h) => h.kind === "published")?.created_at ?? (topic.publishedAt || null);
  const watch = evidence?.watch;
  const facts = [
    [CalendarCheck, "Last reviewed", ai ? "Not reviewed by a person yet" : topic.reviewedOn ? when(`${topic.reviewedOn}T12:00:00`) : "Before we kept review dates"],
    [Users, "Reviewed by", ai ? "No one yet" : "The MedCheck student team"],
    [Bot, "AI use", ai ? "An AI wrote the summary from the sources listed" : topic.aiAssisted ? "An AI wrote the first draft, and our team approved it" : "AI helped word the explanation from sources our team chose"],
    [History, "Added", added && when(added)],
    [RefreshCw, "New studies", watch?.last_checked_at && `Last checked ${when(watch.last_checked_at)}${evidence.new_studies > 0 ? `. ${evidence.new_studies} new ${evidence.new_studies === 1 ? "study is" : "studies are"} waiting for the team` : ""}`],
  ].filter(([, , v]) => v);
  return (
    <div className="card record">
      <div className="record-top">
        {ai ? <span className="ai-tag"><Hourglass size={13} aria-hidden="true" /> {status}</span> : <span className="tag team">{status}</span>}
        {updated && <span className="tag updated"><RefreshCw size={13} aria-hidden="true" /> Updated {when(updated)}</span>}
      </div>
      <p>{STATUS_MEANS[status]}{updated && ` ${STATUS_MEANS.Updated}`}</p>
      <dl>{facts.map(([Icon, k, v]) => <div key={k}><dt><Icon size={16} aria-hidden="true" /> {k}</dt><dd>{v}</dd></div>)}</dl>
      {history.length > 0 && (
        <>
          <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} what changed ({history.length})</button>
          {open && <HistoryList history={history} />}
        </>
      )}
      {children}
    </div>
  );
}
