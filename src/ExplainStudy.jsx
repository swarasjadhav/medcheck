// "Explain this study", under each PubMed source on a claim's page: five ways to read the paper. What it
// says is worked out in src/lib/study-explain.js from the paper's own PubMed record. No AI.
import React, { useId, useState } from "react";
import { ChevronDown, GraduationCap } from "lucide-react";
import { compare, explain, WAYS } from "./lib/study-explain.js";

function Block({ block: b }) {
  return (
    <div className="explain-block">
      {b.warn && <p className="explain-warn" role="alert">{b.warn}</p>}
      {b.title && <h4>{b.title}</h4>}
      {b.text && <p>{b.text}</p>}
      {b.quote && <figure><blockquote>{b.quote}</blockquote><figcaption>{b.from}</figcaption></figure>}
      {b.list && <ul>{b.list.map((x) => <li key={x}>{x}</li>)}</ul>}
      {b.words && <dl>{b.words.map((w) => <div key={w.word}><dt>{w.word}</dt><dd>{w.means}.</dd></div>)}</dl>}
      {b.facts && <dl className="facts">{b.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </div>
  );
}

function Compare({ study, others, notes, number }) {
  const [pick, setPick] = useState(others[0]?.pmid ?? "");
  const id = useId();
  const other = others.find((o) => o.pmid === pick) ?? others[0];
  if (!other) return <p className="meta">This is the only PubMed study on this page, so there's nothing to compare it with.</p>;
  const { rows, verdict } = compare(study, other, notes.get(study.pmid), notes.get(other.pmid));
  return (
    <>
      <label htmlFor={id} className="explain-pick">Compare source {number} with
        <select id={id} value={other.pmid} onChange={(e) => setPick(e.target.value)}>
          {others.map((o) => <option key={o.pmid} value={o.pmid}>{o.number}. {o.title}</option>)}
        </select>
      </label>
      <table className="compare">
        <thead><tr><td /><th scope="col">Source {number}</th><th scope="col">Source {other.number}</th></tr></thead>
        <tbody>{rows.map(([name, a, b]) => <tr key={name}><th scope="row">{name}</th><td>{a}</td><td>{b}</td></tr>)}</tbody>
      </table>
      <p>{verdict}</p>
      {[[number, study], [other.number, other]].map(([n, s]) => s.conclusion && <Block key={n} block={{ title: `Source ${n} concluded`, quote: s.conclusion, from: "The authors' conclusion" }} />)}
    </>
  );
}

/** `study` is this source's card from the server. `others` are the page's other PubMed studies, with their
 *  numbers. `notes` maps a PubMed ID to what MedCheck noted about it. */
export default function ExplainStudy({ study, number, others, notes, topic }) {
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState(WAYS[0].id);
  const id = useId();
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = WAYS[(WAYS.findIndex((w) => w.id === way) + step + WAYS.length) % WAYS.length].id;
    setWay(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };
  return (
    <div className="explain">
      <button type="button" className="explain-open" aria-expanded={open} aria-controls={open ? `${id}-box` : undefined} onClick={() => setOpen(!open)}>
        <GraduationCap size={17} aria-hidden="true" /> Explain this study<span className="sr-only">: {study.title}</span>
        <ChevronDown size={16} aria-hidden="true" className={open ? "turned" : undefined} />
      </button>
      {open && (
        <div id={`${id}-box`} className="explain-box appear">
          <div role="tablist" aria-label="How to explain it" className="chips" onKeyDown={onKeyDown}>
            {WAYS.map((w) => (
              <button key={w.id} id={`${id}-${w.id}`} type="button" role="tab" aria-selected={way === w.id} aria-controls={`${id}-panel`} tabIndex={way === w.id ? 0 : -1} onClick={() => setWay(w.id)}>{w.label}</button>
            ))}
          </div>
          <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${way}`}>
            {way === "compare"
              ? <Compare study={study} others={others} notes={notes} number={number} />
              : explain(way, study, { topic, note: notes.get(study.pmid) }).map((b, i) => <Block key={i} block={b} />)}
          </div>
          <p className="meta explain-foot">Put together by our code from the study's PubMed record. The quotes are the authors' words, and no AI wrote this.{notes.get(study.pmid) && " Which way it points comes from two AI readers that agreed."}</p>
        </div>
      )}
    </div>
  );
}
