// Radar: what's new in the evidence. Everything here comes from published claims and their history
// (src/lib/radar.js). New papers and retractions the nightly check finds go to the team first, so
// they aren't listed here until a person has reviewed them.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import { evidenceChanges, loadHistory, newestClaims, newestStudies, ratingCounts, shortDate } from "../lib/radar.js";
import { supabase } from "../lib/supabase.js";
import { isTrustedLink } from "../lib/trusted-sites.js";
import { COLORS, LEVEL_COLORS, SANS, ClaimRow, EvidenceMeter, ScreenTitle, secondaryButton } from "../ui.jsx";

const FIRST = 5;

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
          <li key={c.level}><i aria-hidden="true" style={{ background: LEVEL_COLORS[c.level].color }} />{c.label}<b>{c.count}</b></li>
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
          <EvidenceMeter level={from} size="sm" />
          <ArrowRight size={15} color={COLORS.muted} aria-label="changed to" />
          <EvidenceMeter level={to} size="sm" />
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
  if (state.step === "loading") return <p className="empty-note" role="status">Checking for changes…</p>;
  if (state.step === "error") {
    return (
      <div role="alert">
        <p className="empty-note">{state.error}</p>
        <button style={{ ...secondaryButton, marginTop: 10 }} onClick={() => setTries((n) => n + 1)}>Try again</button>
      </div>
    );
  }
  if (!changes.length) return <p className="empty-note">No rating has changed yet. When new research moves one, you'll see the old and new rating here.</p>;
  return changes.map((c) => <Change key={`${c.topic.id}-${c.at}`} change={c} saved={isSaved(c.topic.id)} onOpenTopic={onOpenTopic} />);
}

export default function RadarScreen({ topics, onOpenTopic, isSaved }) {
  const [all, setAll] = useState(false);
  const claims = useMemo(() => newestClaims(topics), [topics]);
  const studies = useMemo(() => newestStudies(topics).filter((s) => isTrustedLink(s.source.url)), [topics]);
  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg, fontFamily: SANS }}>
      <div style={{ padding: "24px 20px 12px" }}>
        <ScreenTitle title="Radar" subtitle="New research and changing evidence." />
      </div>
      <div style={{ padding: "0 20px 12px" }}>
        <Section id="radar-spread" title="Where the evidence stands" note={`The ratings of all ${topics.length} claims we've checked.`}>
          <Spread topics={topics} />
        </Section>

        <Section id="radar-changes" title="Changes in the evidence">
          <Changes topics={topics} isSaved={isSaved} onOpenTopic={onOpenTopic} />
        </Section>

        {claims.length > 0 && (
          <Section id="radar-claims" title="Newly checked claims">
            {(all ? claims : claims.slice(0, FIRST)).map(({ topic, at }) => (
              <ClaimRow key={topic.id} topic={topic} onOpen={onOpenTopic} note={shortDate(at)} />
            ))}
            {!all && claims.length > FIRST && <button className="text-button" onClick={() => setAll(true)}>Show all {claims.length}</button>}
          </Section>
        )}

        {studies.length > 0 && (
          <Section id="radar-studies" title="Newest studies behind our ratings" note="The most recent papers our checked claims cite.">
            {studies.map(({ topic, source }) => (
              <div key={source.pmid} className="entry">
                <div className="meta" style={{ marginBottom: 4 }}>{[source.year, source.type, source.publisher].filter(Boolean).join(" · ")}</div>
                <a href={source.url} target="_blank" rel="noreferrer" style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.45, textDecoration: "none" }}>
                  {source.title} <ExternalLink size={13} aria-hidden="true" style={{ verticalAlign: "-1px" }} />
                  <span className="sr-only">(opens in a new window)</span>
                </a>
                <button className="text-button" style={{ display: "block", color: COLORS.muted, fontWeight: 500 }} onClick={() => onOpenTopic(topic)}>
                  Used in: {topic.claim}
                </button>
              </div>
            ))}
            <p className="meta" style={{ margin: "12px 0 0" }}>Study details from PubMed, courtesy of the U.S. National Library of Medicine.</p>
          </Section>
        )}
      </div>
    </div>
  );
}
