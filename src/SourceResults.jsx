// Real articles on a claim, found by code in MedlinePlus, PubMed, Europe PMC and ClinicalTrials.gov
// (api/check-sources.ts with { claim }). No AI and no rating: just each source's own title and a link.
// Shown for any search that matches no reviewed claim, even when AI answers are off.
import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { callApi } from "./lib/api.js";
import { COLORS, SANS, SectionLabel } from "./ui.jsx";
import { IncompleteNote, ResearchCoverage, ResearchFolds } from "./ResearchDetails.jsx";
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

/** Waits until typing stops, then asks the server once. */
export function useSourceSearch(query, delayMs = 700) {
  const [state, setState] = useState({ step: "idle", links: [] });
  const claim = query.trim();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (claim.split(/\s+/).length < 2 || claim.length < 5) { setState({ step: "idle", links: [] }); return; }
    let live = true;
    setState((s) => ({ step: "searching", links: s.links }));
    const t = setTimeout(() => {
      callApi("check-sources", { claim: claim.slice(0, 200) }).then(
        (out) => live && setState({
          step: "done", status: out.status, message: out.message, research: out.research, incomplete: out.incomplete,
          links: (out.links || []).filter((l) => SAFE_SOURCE_LINK.test(String(l.url))),
        }),
        (e) => live && setState({ step: "error", links: [], error: e.message }),
      );
    }, delayMs);
    return () => { live = false; clearTimeout(t); };
  }, [claim, delayMs, tries]);
  return { ...state, again: () => setTries((n) => n + 1) };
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

/** The articles block on the Check page. */
export default function SourceResults({ query }) {
  const s = useSourceSearch(query);
  if (s.step === "idle") return null;
  return (
    <div style={{ margin: "0 0 14px", fontFamily: SANS }}>
      <h3 style={{ fontSize: 15, margin: "0 0 6px", color: COLORS.dark }}>Articles from trusted health sources</h3>
      {s.step === "searching" && !s.links.length && <p role="status" style={{ margin: 0 }}>Searching PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov…</p>}
      {s.step === "error" && <p role="alert" style={{ margin: 0, color: COLORS.rust }}>{s.error}</p>}
      {s.step === "done" && s.status !== "links" && s.message && <p role="status" style={{ margin: 0 }}>{s.message}</p>}
      {s.step === "done" && s.status === "advice" && (
        <p role="status" style={{ margin: 0 }}>This sounds like a question about your own health, so we don't search for it. Please ask a doctor or pharmacist.</p>
      )}
      {s.step === "done" && <IncompleteNote text={s.incomplete} onRetry={s.again} />}
      {s.step === "done" && s.status === "links" && !s.links.length && !s.incomplete && (
        <p role="status" style={{ margin: 0 }}>We searched and didn't find articles close to this claim. That doesn't mean it's true or false. Try fewer or simpler words.</p>
      )}
      {s.step === "done" && <ResearchCoverage research={s.research} />}
      {s.links.length > 0 && (
        <>
          <p style={{ margin: "0 0 8px", fontSize: 13 }}>
            Found by searching these databases directly, not by AI. MedCheck hasn't reviewed these yet, so read them as they are.
          </p>
          <SourceList links={s.links} />
          <p style={{ margin: 0, fontSize: 11, color: COLORS.muted }}>
            Courtesy of the U.S. National Library of Medicine. Health topic summaries from MedlinePlus.gov. Search results from Europe PMC.
          </p>
        </>
      )}
      {s.step === "done" && <ResearchFolds research={s.research} claim={query} />}
    </div>
  );
}
