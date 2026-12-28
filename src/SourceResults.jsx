// Real articles on a claim, found by code in MedlinePlus, PubMed, Europe PMC and ClinicalTrials.gov
// (api/check-sources.ts with { claim }). No AI and no rating: just each source's own title and a link.
// Shown for any search that matches no reviewed claim, even when AI answers are off.
import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { callApi } from "./lib/api.js";
import { COLORS, SANS, SectionLabel, Skeleton, primaryButton, secondaryButton } from "./ui.jsx";
import { IncompleteNote, ResearchFolds } from "./ResearchDetails.jsx";
import { EvidenceSummary, StudyFindings } from "./SearchAnswer.jsx";
import { topLinks } from "./lib/research-view.js";
import { isTrustedLink } from "./lib/trusted-sites.js";

// Only links to the research databases and the trusted health websites are ever shown.
export const SAFE_SOURCE_LINK = { test: (url) => isTrustedLink(url) };

const GROUPS = [
  { source: "MedlinePlus", label: "Health pages from MedlinePlus (NIH)" },
  { source: "PubMed", label: "Studies from PubMed" },
  { source: "Europe PMC", label: "More papers from Europe PMC" },
  { source: "ClinicalTrials.gov", label: "Trials testing this, from ClinicalTrials.gov" },
  { source: "Health website", label: "Trusted health websites" },
];

/** Searches only when the person asks for it, so half-typed or private words never leave the device. */
export function useSourceSearch(query) {
  const [state, setState] = useState({ step: "idle", links: [] });
  const claim = query.trim();
  const latest = useRef(claim);
  // New words: the old results go at once, and an answer still on its way is ignored.
  useEffect(() => {
    latest.current = claim;
    setState({ step: "idle", links: [] });
    return () => { latest.current = null; };
  }, [claim]);
  const search = async () => {
    const still = () => latest.current === claim;
    setState({ step: "searching", links: [] });
    try {
      const out = await callApi("check-sources", { claim: claim.slice(0, 200) });
      if (still()) setState({
        step: "done", status: out.status, message: out.message, research: out.research, findings: out.findings, incomplete: out.incomplete,
        links: (out.links || []).filter((l) => SAFE_SOURCE_LINK.test(String(l.url))),
      });
    } catch (e) {
      if (still()) setState({ step: "error", links: [], error: e.message });
    }
  };
  return { ...state, ready: claim.split(/\s+/).length >= 2 && claim.length >= 5, search };
}

export function SourceList({ links }) {
  return (
    <div>
      {GROUPS.map((g) => {
        const list = links.filter((l) => l.source === g.source);
        if (!list.length) return null;
        return (
          <div key={g.source} style={{ marginBottom: 10 }}>
            <SectionLabel style={{ marginBottom: 4 }}>{g.label}</SectionLabel>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {list.map((l) => (
                <li key={l.url} style={{ marginBottom: 6 }}>
                  <a href={l.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontWeight: 600 }}>
                    {l.title} <ExternalLink size={12} aria-hidden="true" />
                    <span className="sr-only">(opens in a new window)</span>
                  </a>
                  {l.detail && <div style={{ fontSize: 12, color: COLORS.muted }}>{l.detail}</div>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** The few best links first; the whole list, grouped by database, on a tap. `quoted`: studies already
 *  shown under "What the studies said", so they aren't repeated until the whole list is opened. */
export function Articles({ links, quoted = [] }) {
  const [all, setAll] = useState(false);
  const shown = new Set(quoted.map((f) => f.url)), rest = links.filter((l) => !shown.has(l.url));
  const top = topLinks(rest.length ? rest : links);
  if (all) return <SourceList links={links} />;
  return (
    <>
      <ul className="card article-list">
        {top.map((l) => (
          <li key={l.url}>
            <a href={l.url} target="_blank" rel="noreferrer">
              {l.title} <ExternalLink size={13} aria-hidden="true" />
              <span className="sr-only">(opens in a new window)</span>
              <span className="meta">{[l.source, l.detail].filter(Boolean).join(" · ")}</span>
            </a>
          </li>
        ))}
      </ul>
      {links.length > top.length && <button type="button" className="text-button" onClick={() => setAll(true)}>Show all {links.length} articles</button>}
    </>
  );
}

/** The articles block on the Check page. `searchNow`: the person already asked for this search (the
 *  arrow, Enter or a suggested question), so it starts without a second tap.
 *  `onFound(true)`: the search is done and found something. `extra` goes under the findings, once a real
 *  claim has been searched for: not for a question about someone's own health, a dose or an emergency. */
export default function SourceResults({ query, searchNow = false, onFound = null, extra = null }) {
  const s = useSourceSearch(query);
  const claim = query.trim();
  useEffect(() => { if (searchNow && s.ready) s.search(); }, [searchNow, claim]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = s.step === "done" && s.links.length > 0 && !s.incomplete;
  useEffect(() => { onFound?.(found); }, [found]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.ready) return null;
  if (s.step === "idle") {
    return (
      <div style={{ margin: "0 0 14px", fontFamily: SANS }}>
        <button type="button" onClick={s.search} style={{ ...primaryButton, width: "100%", minHeight: 50, fontSize: 15 }}><Search size={16} aria-hidden="true" /> Search the research</button>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>Free, no account needed. Only the words you typed are sent, and only when you tap.</p>
      </div>
    );
  }
  return (
    <div style={{ margin: "0 0 14px", fontFamily: SANS }}>
      {s.step === "done" && s.status === "links" && !s.incomplete && (
        <>
          <EvidenceSummary research={s.research} />
          <StudyFindings findings={s.findings} />
        </>
      )}
      {s.step === "done" && s.status === "links" && s.links.length > 0 && extra}
      {s.step !== "done" || s.links.length > 0 ? <h3 className="section-heading">{s.findings?.length ? "More articles" : "Articles"} from trusted health sources</h3> : null}
      {s.step === "searching" && !s.links.length && (
        <>
          <p style={{ margin: "0 0 12px" }}>Searching PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov… This can take about 10 seconds.</p>
          <Skeleton rows={4} label="Searching the research" />
        </>
      )}
      {s.step === "error" && (
        <div role="alert" className="empty-note">
          <p style={{ margin: "0 0 12px", color: COLORS.body }}>{s.error}</p>
          <button type="button" onClick={s.search} style={secondaryButton}>Search again</button>
        </div>
      )}
      {s.step === "done" && s.status !== "links" && s.message && <p role="status" style={{ margin: 0 }}>{s.message}</p>}
      {s.step === "done" && s.status === "advice" && (
        <p role="status" style={{ margin: 0 }}>This sounds like a question about your own health, so we don't search for it. Please ask a doctor or pharmacist.</p>
      )}
      {s.step === "done" && <IncompleteNote text={s.incomplete} onRetry={s.search} />}
      {s.step === "done" && s.status === "links" && !s.links.length && !s.incomplete && (
        <p role="status" style={{ margin: 0 }}>We searched and didn't find articles close to this claim. That doesn't mean it's true or false. Try fewer or simpler words.</p>
      )}
      {s.step === "done" && s.status === "links" && !s.links.length && <div style={{ marginTop: 16 }}>{extra}</div>}
      {s.links.length > 0 && (
        <>
          <Articles links={s.links} quoted={s.findings} />
          <p style={{ margin: "8px 0 0", fontSize: 12.5, color: COLORS.muted }}>
            Found by searching the databases directly, not by AI. MedCheck hasn't reviewed these articles.
          </p>
        </>
      )}
      {s.step === "done" && <ResearchFolds research={s.research} claim={query} />}
      {s.links.length > 0 && (
        <p style={{ margin: "8px 0 0", fontSize: 12, color: COLORS.muted }}>
          Courtesy of the U.S. National Library of Medicine. Health topic summaries from MedlinePlus.gov. Search results from Europe PMC.
        </p>
      )}
    </div>
  );
}
