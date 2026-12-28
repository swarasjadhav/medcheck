// What's new in the evidence, opened from the Feed. Everything here comes from published claims and their history
// (src/lib/radar.js). New papers and retractions the nightly check finds go to the team first, so
// they aren't listed here until a person has reviewed them.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import { evidenceChanges, loadHistory, newestClaims, newestStudies, ratingCounts, shortDate } from "../lib/radar.js";
import { kindMeans } from "../lib/study-kinds.js";
import { supabase } from "../lib/supabase.js";
import { isTrustedLink } from "../lib/trusted-sites.js";
import { BackButton, COLORS, LEVEL_COLORS, ClaimRow, LevelIcon, RatingBadge, ScreenTitle, Skeleton, secondaryButton } from "../ui.jsx";

const FIRST = 5;
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);

function Section({ id, title, note, children }) {
  return (
    <section aria-labelledby={id} className="page-section">
      <h2 id={id}>{title}</h2>
      {note && <p className="section-note">{note}</p>}
      {children}
    </section>
  );
}

function Spread({ topics }) {
  const counts = ratingCounts(topics).filter((c) => c.count > 0);
  return (
    <>
      <div className="spread" aria-hidden="true">
        {counts.map((c) => (
          <span key={c.level} title={`${c.label}: ${c.count} of ${topics.length} claims`} style={{ flex: c.count, background: LEVEL_COLORS[c.level].color }} />
        ))}
      </div>
      <ul className="spread-key">
        {counts.map((c) => (
          <li key={c.level}><span style={{ display: "inline-flex", color: LEVEL_COLORS[c.level].color }}><LevelIcon level={c.level} /></span>{c.label}<b>{c.count}</b></li>
        ))}
      </ul>
    </>
  );
}

function Change({ change, saved, onOpenTopic }) {
  const { topic, at, from, to, changed } = change;
  return (
    <div className="entry">
      <div className="meta" style={{ marginBottom: 6 }}>{shortDate(at)}{saved ? " · You saved this" : ""}</div>
      <p style={{ margin: "0 0 10px", fontSize: 15.5, fontWeight: 600, lineHeight: 1.4, color: COLORS.dark }}>{topic.claim}</p>
      {changed ? (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <RatingBadge level={from} />
          <ArrowRight size={15} color={COLORS.muted} aria-label="changed to" />
          <RatingBadge level={to} />
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: 14, color: COLORS.muted }}>Reviewed again. The rating stayed the same.</p>
      )}
      <button className="text-button" onClick={() => onOpenTopic(topic)}>See the evidence</button>
    </div>
  );
}

function Changes({ topics, isSaved, onOpenTopic }) {
  const [state, setState] = useState({ step: "loading", rows: [] });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ step: "loading", rows: [] });
    loadHistory(supabase).then(
      (rows) => live && setState({ step: "done", rows }),
      (e) => live && setState({ step: "error", rows: [], error: e.message }),
    );
    return () => { live = false; };
  }, [tries]);
  const changes = useMemo(() => evidenceChanges(state.rows, topics).slice(0, 10), [state.rows, topics]);
  if (state.step === "loading") return <Skeleton rows={1} label="Checking for changes" />;
  if (state.step === "error") {
    return (
      <div role="alert">
        <p className="empty-note">{state.error}</p>
        <button style={{ ...secondaryButton, marginTop: 10 }} onClick={() => setTries((n) => n + 1)}>Try again</button>
      </div>
    );
  }
  if (!changes.length) return <p className="empty-note">No rating has changed yet. When new research moves one, you'll see the old and new rating here.</p>;
  return <div className="card entries">{changes.map((c) => <Change key={`${c.topic.id}-${c.at}`} change={c} saved={isSaved(c.topic.id)} onOpenTopic={onOpenTopic} />)}</div>;
}

export default function RadarScreen({ topics, onOpenTopic, isSaved, onBack }) {
  const [all, setAll] = useState(false);
  const claims = useMemo(() => newestClaims(topics), [topics]);
  const studies = useMemo(() => newestStudies(topics).filter((s) => isTrustedLink(s.source.url)), [topics]);
  return (
    <div className="page">
      <BackButton onClick={onBack} />
      <ScreenTitle title="What's new in the evidence" subtitle="New claims, recent studies and ratings that changed." />
      <div>
        <Section id="radar-spread" title="Where the evidence stands" note={`The ratings of all ${topics.length} claims in MedCheck, including the ones still under review.`}>
          <div className="card" style={{ padding: 18 }}><Spread topics={topics} /></div>
        </Section>

        <Section id="radar-changes" title="Changes in the evidence">
          <Changes topics={topics} isSaved={isSaved} onOpenTopic={onOpenTopic} />
        </Section>

        {claims.length > 0 && (
          <Section id="radar-claims" title="New claims">
            {(all ? claims : claims.slice(0, FIRST)).map(({ topic, at }) => (
              <ClaimRow key={topic.id} topic={topic} onOpen={onOpenTopic} note={shortDate(at)} />
            ))}
            {!all && claims.length > FIRST && <button className="text-button" onClick={() => setAll(true)}>Show all {claims.length}</button>}
          </Section>
        )}

        {studies.length > 0 && (
          <Section id="radar-studies" title="Newest studies behind our ratings" note="The most recent papers our claims cite, and what each one is part of.">
            <div className="card entries">{studies.map(({ topic, source }) => (
              <div key={source.pmid} className="entry">
                <div className="meta" style={{ marginBottom: 4 }}>{[source.year, source.type, source.publisher].filter(Boolean).join(" · ")}</div>
                <a href={source.url} target="_blank" rel="noreferrer" style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.45, textDecoration: "none", color: COLORS.dark }}>
                  {source.title} <ExternalLink size={13} aria-hidden="true" style={{ verticalAlign: "-1px" }} />
                  <span className="sr-only">(opens in a new window)</span>
                </a>
                {kindMeans(source.type) && <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.5, color: COLORS.muted }}>{source.type}: {lowerFirst(kindMeans(source.type))}.</p>}
                <div style={{ margin: "12px 0 0", padding: "12px 14px", borderRadius: 12, background: COLORS.tipBg, fontSize: 14, lineHeight: 1.5, color: COLORS.body }}>
                  <p style={{ margin: "0 0 8px" }}><strong style={{ color: COLORS.dark }}>Why it matters:</strong> it's one of {topic.sources.length === 1 ? "the sources" : `the ${topic.sources.length} sources`} behind our rating of "{topic.claim}."</p>
                  <RatingBadge level={topic.verdict} />
                  <p style={{ margin: "8px 0 0" }}>All the evidence together: {topic.short}</p>
                </div>
                <button className="text-button" onClick={() => onOpenTopic(topic)}>See the evidence<span className="sr-only"> on {topic.claim}</span></button>
              </div>
            ))}</div>
            <p className="meta" style={{ margin: "12px 0 0" }}>Study details from PubMed, courtesy of the U.S. National Library of Medicine.</p>
          </Section>
        )}
      </div>
    </div>
  );
}
