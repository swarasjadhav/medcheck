// Evidence X-Ray: what's inside an answer, on one tap. It draws the research record the server keeps
// (api/_lib/evidence.ts): how the question was read, the path from every record found to the best
// matches, the kinds of studies, what the counted ones found, and the limits. Every number and bar
// comes from that record. A part the record doesn't have isn't drawn. The parts that are lists or
// text (why, sources, history) are in ResearchDetails.jsx and go inside as `children`.
import React from "react";
import { ScanSearch } from "lucide-react";
import { findingsOf, kindsOfPapers, readAs, searchLimits, searchPath } from "./lib/research-view.js";
import { LEVEL_COLORS } from "./ui.jsx";

function Bars({ items }) {
  return (
    <ul className="xray-bars">
      {items.map((x) => (
        <li key={x.label}>
          <span className="row"><span>{x.label}</span><b>{x.value ?? x.count}</b></span>
          <span className="track" aria-hidden="true">{x.share > 0 && <i style={{ width: `${x.share * 100}%`, ...(x.level && { background: LEVEL_COLORS[x.level].color }) }} />}</span>
          {x.means && <span className="meta">{x.means}</span>}
        </li>
      ))}
    </ul>
  );
}

function Picture({ title, note, children }) {
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {note && <p className="meta">{note}</p>}
      {children}
    </section>
  );
}

/** `rated`: the claim has a rating, even when this record isn't the one behind it. */
export function XrayPictures({ research, assessment = null, rated = Boolean(assessment) }) {
  const ideas = readAs(research?.ideas), path = searchPath(research, assessment), kinds = research?.complete === false ? [] : kindsOfPapers(research?.papers);
  const found = findingsOf(assessment), limits = searchLimits(research, rated);
  return (
    <>
      {ideas.length > 0 && (
        <Picture title="How we read the question" note="We looked for papers that mention these ideas, under any of their names.">
          <ul className="xray-ideas">{ideas.map((x) => <li key={x.name}><b>{x.name}</b>{x.others.length > 0 && `also ${x.others.join(", ")}`}</li>)}</ul>
        </Picture>
      )}
      {found.length > 0 && (
        <Picture title="What the counted studies found" note="This isn't a vote. One good review can outweigh many small studies.">
          <Bars items={found} />
        </Picture>
      )}
      {path.length > 0 && <Picture title={assessment ? "From the search to the verdict" : "From the search to the best matches"}><Bars items={path} /></Picture>}
      {kinds.length > 0 && (
        <Picture title="What kinds of studies they are" note={`The ${assessment ? "papers we read" : "best matches"}, sorted by our code from PubMed's labels and the papers' own summaries. It can get a few wrong.`}>
          <Bars items={kinds} />
        </Picture>
      )}
      {limits.length > 0 && <Picture title="What this can't tell you"><ul className="xray-limits">{limits.map((x) => <li key={x}>{x}</li>)}</ul></Picture>}
    </>
  );
}

export function XrayScanning() {
  return (
    <div className="xray-scanning" role="status">
      <span className="sr-only">Searching the research databases</span>
      {["PubMed", "Europe PMC", "ClinicalTrials.gov", "MedlinePlus"].map((x) => <span key={x} aria-hidden="true">{x}</span>)}
    </div>
  );
}

export default function EvidenceXray({ research, assessment = null, children }) {
  const path = searchPath(research, assessment);
  return (
    <details className="card xray">
      <summary>
        <span className="xray-icon"><ScanSearch size={22} aria-hidden="true" /></span>
        <span style={{ minWidth: 0 }}>
          <span className="xray-name">Evidence X-Ray</span>
          <span className="meta">{path.length > 0 ? `${path[0].value} records found, ${path.at(-1).value} ${assessment ? "counted" : "best matches"}. See how.` : research?.complete === false ? "This search didn't finish" : "See the research behind this claim"}</span>
        </span>
      </summary>
      <div className="xray-body">{children}</div>
    </details>
  );
}
