// What stands behind an answer: the verdict and how sure we are, why, what could change it, exactly
// what was searched, every source, and what changed over time. All of it comes from the research record
// the server keeps (api/_lib/evidence.ts). The simple answer stays on top; these open on a tap.
import React, { useEffect, useState } from "react";
import { AlertTriangle, BellRing, Bookmark, ExternalLink, RefreshCw } from "lucide-react";
import { callApi } from "./lib/api.js";
import { requestClaim, sendReport } from "./lib/reports.js";
import { coverageLines, coverageSummary, databaseLines, groupPapers, NOTICES, paperLine, scholarUrl, when } from "./lib/research-view.js";
import { isTrustedLink } from "./lib/trusted-sites.js";
import { CONFIDENCE, VERDICTS } from "./lib/verdicts.js";
import { markSeen, readSeen, updatedClaims } from "./lib/claim-updates.js";
import { EVIDENCE_LEVELS } from "./evidence-levels.js";
import { COLORS, LevelIcon, LevelSteps, SANS, SectionLabel, primaryButton, secondaryButton } from "./ui.jsx";

const small = { fontFamily: SANS, fontSize: 13, lineHeight: 1.5, color: COLORS.muted, margin: "0 0 8px" };
const body = { fontFamily: SANS, fontSize: 14, lineHeight: 1.55, color: COLORS.body, margin: "0 0 8px" };
const TONE = { supported: "strong", mostly_supported: "limited", mixed: "unclear", insufficient: "unclear", mostly_contradicted: "contradicts", contradicted: "contradicts" };

function Fold({ title, children, open = false }) {
  return (
    <details open={open} style={{ borderTop: `1px solid ${COLORS.border}`, fontFamily: SANS }}>
      <summary style={{ cursor: "pointer", padding: "13px 0", minHeight: 20, fontSize: 14.5, fontWeight: 600, color: COLORS.teal }}>{title}</summary>
      <div style={{ paddingBottom: 8 }}>{children}</div>
    </details>
  );
}
const Lines = ({ items }) => <ul style={{ ...body, paddingLeft: 20 }}>{items.map((x) => <li key={x} style={{ marginBottom: 4 }}>{x}</li>)}</ul>;

/** The rating, then the two details under it: exactly why it got that rating, and how sure we are. The
 *  verdict is worked out from the rating (api/_lib/verdict.ts), so the two always agree. On a claim's own
 *  page the rating is already at the top, so `rating` is off there. */
export function VerdictCard({ assessment: a, rating = true }) {
  const v = VERDICTS[a?.verdict], c = CONFIDENCE[a?.confidence];
  if (!v || !c) return null;
  const level = EVIDENCE_LEVELS[a.rating] ? a.rating : TONE[a.verdict];
  const line = (name, x) => (
    <div style={{ padding: "12px 16px", borderTop: rating || name !== "In detail" ? `1px solid ${COLORS.border}` : "none", fontSize: 14, lineHeight: 1.55, color: COLORS.body }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: COLORS.muted }}>{name}</span><strong style={{ color: COLORS.dark, textAlign: "right" }}>{x.label}</strong></div>
      {x.means}
    </div>
  );
  return (
    <div className="card" style={{ overflow: "hidden", marginBottom: 14, fontFamily: SANS }}>
      {rating && <div className={`rating-band level-${level}`}><span><LevelIcon level={level} size={17} /><span className="sr-only">Evidence rating: </span>{EVIDENCE_LEVELS[level].label}</span><LevelSteps level={level} /></div>}
      {line("In detail", v)}
      {line("Confidence", c)}
    </div>
  );
}

export function WhyVerdict({ assessment: a }) {
  if (!a) return null;
  return (
    <>
      <Fold title="Why this verdict?">
        <Lines items={a.why} />
        {a.lowered.length > 0 && <><p style={{ ...body, fontWeight: 600 }}>Why the confidence isn't higher</p><Lines items={a.lowered} /></>}
        <p style={small}>Our own written rules, not an AI, turn the studies' results into the verdict and the confidence.</p>
      </Fold>
      <Fold title="What could change this conclusion?"><Lines items={a.could_change} /></Fold>
    </>
  );
}

export function IncompleteNote({ text, onRetry = null }) {
  if (!text) return null;
  return (
    <div role="alert" style={{ display: "flex", gap: 8, background: COLORS.warnBg, border: `1px solid ${COLORS.warnLine}`, borderRadius: 10, padding: "10px 14px", margin: "0 0 12px" }}>
      <AlertTriangle size={16} color={COLORS.rust} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <div style={{ fontFamily: SANS, fontSize: 13, lineHeight: 1.5, color: COLORS.warnText }}>
        {text}
        {onRetry && <div><button type="button" onClick={onRetry} style={{ ...secondaryButton, marginTop: 8, display: "inline-flex", alignItems: "center", gap: 6 }}><RefreshCw size={14} aria-hidden="true" /> Search again</button></div>}
      </div>
    </div>
  );
}

/** How much work is behind the answer. Every number comes from this search. */
export function ResearchCoverage({ research }) {
  const items = coverageSummary(research);
  if (items.length < 2) return null;
  return (
    <section aria-label="Research coverage" style={{ margin: "0 0 18px" }}>
      <SectionLabel>Research coverage</SectionLabel>
      <dl className="coverage">
        {items.map((x) => <div key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}
      </dl>
    </section>
  );
}

export function SearchTransparency({ research: r }) {
  if (!r?.databases?.length) return null;
  const left = r.coverage?.left_out || [];
  return (
    <Fold title="Search Transparency">
      {!r.complete && <p style={{ ...body, color: COLORS.rust, fontWeight: 600 }}>This search didn't finish, so studies may be missing.</p>}
      <SectionLabel>Databases</SectionLabel>
      <ul style={{ ...body, paddingLeft: 20 }}>
        {databaseLines(r.databases).map((d) => <li key={d.name}><strong>{d.name}</strong>: <span style={d.ok ? undefined : { color: COLORS.rust }}>{d.text}</span></li>)}
      </ul>
      <SectionLabel>What happened to the results</SectionLabel>
      <dl style={{ ...body, display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 14px" }}>
        {coverageLines(r.coverage, r.databases.some((d) => d.name === "ClinicalTrials.gov" && d.status === "ok") ? r.trials : null).map((x) => <React.Fragment key={x.label}><dt>{x.label}</dt><dd style={{ margin: 0, textAlign: "right", fontWeight: 600 }}>{x.value}</dd></React.Fragment>)}
      </dl>
      {left.length > 0 && <><SectionLabel>Why papers were left out</SectionLabel><Lines items={left.map((x) => `${x.reason}: ${x.count.toLocaleString("en-US")}`)} /></>}
      <p style={small}>
        {when(r.searched_at) && `Last searched ${when(r.searched_at)}. `}{when(r.evaluated_at) && `Evidence last weighed ${when(r.evaluated_at)}.`}
      </p>
      {r.queries?.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer", fontSize: 13, color: COLORS.teal, padding: "6px 0" }}>The exact searches ({r.queries.length})</summary>
          <ul style={{ ...small, paddingLeft: 18 }}>
            {r.queries.map((q, i) => (
              <li key={i} style={{ marginBottom: 8 }}>{q.database}: {q.why} ({q.found === null ? "didn't work" : `${q.found} found`})<br /><code style={{ fontSize: 11, wordBreak: "break-word" }}>{q.query}</code></li>
            ))}
          </ul>
        </details>
      )}
    </Fold>
  );
}

function PaperItem({ p }) {
  return (
    <li style={{ marginBottom: 10 }}>
      {isTrustedLink(p.url)
        ? <a href={p.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontWeight: 600, fontSize: 13.5 }}>{p.title}<span className="sr-only"> (opens in a new window)</span></a>
        : <span style={{ fontWeight: 600, fontSize: 13.5 }}>{p.title}</span>}
      <div style={{ fontSize: 12, color: COLORS.muted }}>{paperLine(p)}</div>
      {p.notice && <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.rust }}>{NOTICES[p.notice.kind]}</div>}
      {p.excluded && <div style={{ fontSize: 12, color: COLORS.muted }}>Why: {p.excluded}</div>}
    </li>
  );
}
export function AllSources({ research: r, rated = false }) {
  const groups = groupPapers(r?.papers, rated);
  if (!groups.length) return null;
  return (
    <Fold title="View all sources">
      {groups.map((g) => (
        <section key={g.id} aria-label={g.title}>
          <SectionLabel>{g.title} ({g.list.length})</SectionLabel>
          <ul style={{ margin: "0 0 12px", paddingLeft: 18 }}>{g.list.map((p) => <PaperItem key={p.key} p={p} />)}</ul>
        </section>
      ))}
      {r.more_papers > 0 && <p style={small}>{r.more_papers.toLocaleString("en-US")} more papers were screened and left out. They're counted under Search Transparency.</p>}
    </Fold>
  );
}

/** For a claim page the report goes to Reports; for a search nobody has reviewed, to Requests. */
export function ReportMissing({ claimId = null, claim = "" }) {
  const [text, setText] = useState("");
  const [state, setState] = useState({ step: "idle" });
  const send = async (e) => {
    e.preventDefault();
    setState({ step: "sending" });
    try {
      if (claimId) await sendReport({ claimId, reason: "outdated", details: `Missing research: ${text}` });
      else await requestClaim(`Missing study: ${text.trim().slice(0, 90)} (for: ${claim.trim().slice(0, 80)})`);
      setState({ step: "sent" });
    } catch (err) {
      setState({ step: "error", error: err.message });
    }
  };
  return (
    <Fold title="Report missing research">
      {state.step === "sent" ? <p role="status" style={body}>Thank you. The team will look at it.</p> : (
        <form onSubmit={send}>
          <label style={{ ...body, display: "block" }}>Paste the study's link, PubMed ID or title
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} style={{ display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, marginTop: 4, padding: 8, borderRadius: 10, border: `1px solid ${COLORS.border}`, background: COLORS.white, color: COLORS.dark, fontSize: 16 }} />
          </label>
          <button type="submit" disabled={text.trim().length < 5 || state.step === "sending"} style={secondaryButton}>{state.step === "sending" ? "Sending…" : "Send to the team"}</button>
          {state.step === "error" && <p role="alert" style={{ ...body, color: COLORS.rust }}>{state.error}</p>}
        </form>
      )}
    </Fold>
  );
}

export const ScholarLink = ({ claim }) => (
  <a href={scholarUrl(claim)} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: COLORS.teal, fontWeight: 600, fontFamily: SANS, fontSize: 14, minHeight: 44 }}>
    Look on Google Scholar <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">(opens in a new window)</span>
  </a>
);

/** Everything behind a search result, folded. */
export function ResearchFolds({ research, assessment = null, claim = "", claimId = null, report = true }) {
  if (!research && !assessment) return null;
  return (
    <div style={{ margin: "12px 0", borderBottom: `1px solid ${COLORS.border}` }}>
      <WhyVerdict assessment={assessment} />
      <AllSources research={research} rated={Boolean(assessment)} />
      <SearchTransparency research={research} />
      {report && <ReportMissing claim={claim} claimId={claimId} />}
    </div>
  );
}

/** The same, behind one tap, so a search's result page stays short. */
export function ResearchDetailsFold({ research, claim }) {
  if (!research) return null;
  return (
    <div style={{ margin: "14px 0 0", borderBottom: `1px solid ${COLORS.border}` }}>
      <Fold title="How we searched">
        <ResearchCoverage research={research} />
        <ResearchFolds research={research} claim={claim} />
      </Fold>
    </div>
  );
}

function HistoryList({ history }) {
  const name = (v) => EVIDENCE_LEVELS[v]?.label;
  return (
    <ul style={{ ...body, paddingLeft: 20 }}>
      {history.map((h, i) => (
        <li key={i} style={{ marginBottom: 6 }}><strong>{when(h.created_at)}</strong>: {h.note}{h.kind === "updated" && h.old_verdict !== h.new_verdict && ` (${name(h.old_verdict)} before, ${name(h.new_verdict)} now)`}</li>
      ))}
    </ul>
  );
}

/** On a published claim's page. `saved` and `onToggleSave` make "Follow" the same thing as Save. */
export function ClaimResearch({ topic, saved, onToggleSave }) {
  const [e, setE] = useState(null);
  const [fresh, setFresh] = useState({ step: "idle" });
  useEffect(() => {
    let live = true;
    setE(null); setFresh({ step: "idle" });
    callApi("check-sources", { evidence: topic.id }).then((out) => live && setE(out), () => live && setE({}));
    return () => { live = false; };
  }, [topic.id]);
  const search = async () => {
    setFresh({ step: "searching" });
    try {
      setFresh({ step: "done", out: await callApi("check-sources", { claim: topic.claim }) });
    } catch (err) {
      setFresh({ step: "error", error: err.message });
    }
  };
  const out = fresh.out;
  const cited = new Set(topic.sources.map((s) => s.pmid).filter(Boolean));
  const notHere = (out?.research?.papers || []).filter((p) => p.read && p.role === "direct" && !cited.has(p.pmid)).slice(0, 8);
  return (
    <section aria-label="More about the research">
      {e?.notices?.length > 0 && (
        <IncompleteNote text={`${e.notices.some((x) => x.kind === "retracted") ? "A study used here has been retracted by its journal" : "A journal has raised a concern about a study used here"} (PubMed ${e.notices.map((x) => x.pmid).join(", ")}). The team is reviewing this claim, so read the rating with care.`} />
      )}
      {e?.assessment && <VerdictCard assessment={e.assessment} rating={false} />}
      <div style={{ borderBottom: `1px solid ${COLORS.border}` }}>
        <Fold title="More about the research">
          {!e?.assessment && e && <p style={small}><strong>Confidence: not assessed yet.</strong> This claim has our four-level rating above. It was rated before MedCheck kept a full record of each search, so there's no confidence level or list of steps for it. Its sources are below.</p>}
          <div style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            <WhyVerdict assessment={e?.assessment} />
            <AllSources research={e?.research} rated={Boolean(e?.assessment)} />
            <SearchTransparency research={e?.research} />
            {(e?.history?.length > 0 || e?.watch) && (
              <Fold title="View evidence history">
                {e.watch?.last_checked_at && <p style={body}>Last checked for new studies {when(e.watch.last_checked_at)}{e.watch.last_complete === false ? ", but the search didn't finish. It will run again" : ""}.{e.new_studies > 0 ? ` ${e.new_studies} new ${e.new_studies === 1 ? "study is" : "studies are"} waiting for the team to read.` : ""}</p>}
                {e.history?.length > 0 && <HistoryList history={e.history} />}
              </Fold>
            )}
            <Fold title="Look for newer research">
              <p style={body}>Searches the databases again right now. It doesn't change the rating: the team reviews new studies first.</p>
              <button type="button" onClick={search} disabled={fresh.step === "searching"} style={secondaryButton}>{fresh.step === "searching" ? "Searching…" : "Search now"}</button>
              {fresh.step === "error" && <p role="alert" style={{ ...body, color: COLORS.rust }}>{fresh.error}</p>}
              {out && (
                <div role="status" style={{ marginTop: 10 }}>
                  <IncompleteNote text={out.incomplete} />
                  {out.message && <p style={body}>{out.message}</p>}
                  {notHere.length > 0 && <><p style={body}>Studies close to this claim that aren't cited on this page:</p><ul style={{ margin: 0, paddingLeft: 18 }}>{notHere.map((p) => <PaperItem key={p.key} p={p} />)}</ul></>}
                  {out.status === "links" && !out.incomplete && !notHere.length && <p style={body}>Nothing close to this claim that isn't already cited here.</p>}
                </div>
              )}
              <div><ScholarLink claim={topic.claim} /></div>
            </Fold>
            <ReportMissing claimId={topic.id} claim={topic.claim} />
          </div>
          <button type="button" aria-pressed={saved} onClick={() => onToggleSave(topic.id)} style={{ ...(saved ? secondaryButton : primaryButton), marginTop: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Bookmark size={15} aria-hidden="true" /> {saved ? "Following this claim" : "Follow this claim"}
          </button>
          <p style={{ ...small, margin: "6px 0 0" }}>Following saves the claim and shows you a note in MedCheck when it's reviewed again.</p>
        </Fold>
      </div>
    </section>
  );
}

/** Saved claims that were reviewed again since this person last looked. */
export function UpdateNotes({ topics, savedIds, onOpenTopic }) {
  const [seen, setSeen] = useState(readSeen);
  // First time a saved claim is met here, remember it as it is now. Only later changes are news.
  useEffect(() => {
    const unseen = savedIds.map((id) => topics.find((t) => t.id === id)).filter((t) => t?.publishedAt && !seen[t.id]);
    if (unseen.length) setSeen(markSeen(unseen));
  }, [topics, savedIds, seen]);
  const news = updatedClaims(topics, savedIds, seen);
  if (!news.length) return null;
  return (
    <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
      {news.map(({ topic: t, ratingChanged }) => (
        <div key={t.id} role="status" style={{ background: COLORS.selected, borderRadius: 14, padding: "14px 16px" }}>
          <p style={{ ...body, color: COLORS.dark }}><BellRing size={15} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 6, color: COLORS.teal }} />
            {ratingChanged ? `The rating changed to "${EVIDENCE_LEVELS[t.verdict]?.label}"` : "Reviewed again, same rating"}: <strong>{t.claim}</strong></p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" style={primaryButton} onClick={() => { setSeen(markSeen([t])); onOpenTopic(t); }}>See what changed</button>
            <button type="button" style={secondaryButton} onClick={() => setSeen(markSeen([t]))}>Got it</button>
          </div>
        </div>
      ))}
    </div>
  );
}
