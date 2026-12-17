// For a claim the team hasn't reviewed: every source MedCheck's code found (PubMed, Europe PMC,
// MedlinePlus, ClinicalTrials.gov), each with an AI summary of what it found, and an overall summary
// that cites them by number (api/_lib/digest.ts). Off-topic results are left out by the AI and the
// list says how many. Without AI (switched off, or not signed in) it shows the plain source list.
import React, { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { callApi } from "./lib/api.js";
import { ConsentBox, agreeToAi } from "./AiAnswer.jsx";
import SourceResults, { SAFE_SOURCE_LINK } from "./SourceResults.jsx";
import { COLORS, SANS, SectionLabel, secondaryButton } from "./ui.jsx";

export const FINDING_LABELS = {
  supports: { text: "Supports the claim", color: "#256B5E" },
  contradicts: { text: "Goes against the claim", color: "#9E4417" },
  no_effect: { text: "Found no effect", color: "#9E4417" },
  mixed: { text: "Mixed results", color: "#6F675C" },
  unclear: { text: "Doesn't say clearly", color: "#6F675C" },
};

const SOURCE_NAMES = { PubMed: "PubMed", "Europe PMC": "Europe PMC", MedlinePlus: "MedlinePlus (NIH)", "ClinicalTrials.gov": "ClinicalTrials.gov" };
const refText = (refs) => (refs?.length ? ` [${refs.join(", ")}]` : "");

export function DigestView({ out }) {
  const sources = (out.sources || []).filter((s) => SAFE_SOURCE_LINK.test(String(s.url)));
  return (
    <div role="status">
      {out.overall?.length > 0 && (
        <>
          <SectionLabel>Summary of the research</SectionLabel>
          {out.overall.map((l, i) => <p key={i} style={{ margin: "0 0 6px", color: COLORS.dark }}>{l.text}{refText(l.refs)}</p>)}
        </>
      )}
      <p style={{ margin: "4px 0 10px", fontSize: 12, color: COLORS.muted, fontStyle: "italic" }}>{out.label}</p>
      <SectionLabel>{sources.length} {sources.length === 1 ? "source" : "sources"} about this claim</SectionLabel>
      <ol style={{ margin: "0 0 8px", paddingLeft: 22 }}>
        {sources.map((s) => {
          const f = FINDING_LABELS[s.finding];
          return (
            <li key={s.url} style={{ marginBottom: 12 }}>
              <a href={s.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontWeight: 600 }}>{s.title}</a>
              <span className="sr-only"> (opens in a new window)</span>
              <div style={{ fontSize: 12, color: COLORS.muted }}>{[SOURCE_NAMES[s.source], s.detail].filter(Boolean).join(" · ")}</div>
              {f && <div style={{ fontSize: 12, fontWeight: 700, color: f.color, margin: "2px 0" }}>{f.text}</div>}
              {s.summary && <p style={{ margin: 0 }}>{s.summary}</p>}
            </li>
          );
        })}
      </ol>
      {out.left_out > 0 && (
        <p style={{ margin: "0 0 6px", fontSize: 12, color: COLORS.muted }}>
          {out.left_out} other {out.left_out === 1 ? "result was" : "results were"} found but weren't about this claim, so {out.left_out === 1 ? "it's" : "they're"} left out.
        </p>
      )}
      <p style={{ margin: 0, fontSize: 11, color: COLORS.muted }}>
        Sources found by searching the databases directly. Courtesy of the U.S. National Library of Medicine; health topic summaries from MedlinePlus.gov; search results from Europe PMC. AI can be wrong. For education only, not medical advice.
      </p>
    </div>
  );
}

export default function ResearchSummary({ query, user, aiOn, onGoToAccount, delayMs = 1500 }) {
  const claim = query.trim();
  const [state, setState] = useState({ step: "idle" });
  const [tries, setTries] = useState(0);
  const useAi = aiOn && Boolean(user);

  useEffect(() => {
    if (!useAi || claim.split(/\s+/).length < 2 || claim.length < 5) { setState({ step: "idle" }); return; }
    let live = true;
    setState({ step: "waiting" });
    const t = setTimeout(() => {
      setState({ step: "loading" });
      callApi("ai-answer", { claim: claim.slice(0, 200), digest: true }).then(
        (out) => live && setState({ step: "done", out }),
        (e) => live && setState(e.message === "consent_needed" ? { step: "consent" } : { step: "error", error: e.message }),
      );
    }, delayMs);
    return () => { live = false; clearTimeout(t); };
  }, [claim, useAi, tries, delayMs]);

  if (!useAi || state.step === "error") {
    return (
      <>
        {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "0 0 8px" }}>{state.error} Here are the sources without summaries.</p>}
        <SourceResults query={query} />
        {aiOn && !user && (
          <div style={{ margin: "0 0 14px" }}>
            <p style={{ margin: "0 0 8px" }}>Sign in and the AI will read each of these sources, summarize what it found, and rate the claim.</p>
            <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
          </div>
        )}
      </>
    );
  }
  if (state.step === "consent") {
    return (
      <div style={{ marginBottom: 14 }}>
        <ConsentBox
          onAgree={async () => { try { await agreeToAi(); setTries((n) => n + 1); } catch (e) { setState({ step: "error", error: e.message }); } }}
          onCancel={() => setState({ step: "error", error: "No problem." })}
        />
      </div>
    );
  }
  if (state.step === "done") {
    const out = state.out;
    return (
      <div style={{ marginBottom: 14, fontFamily: SANS }}>
        {out.status === "digest" && <DigestView out={out} />}
        {out.status !== "digest" && out.message && <p role="status" style={{ margin: "0 0 8px" }}>{out.message}</p>}
        {out.status === "advice" && <p role="status" style={{ margin: 0 }}>This sounds like a question about your own health, so we don't search for it. Please ask a doctor or pharmacist.</p>}
        {out.status === "links" && <SourceResults query={query} />}
      </div>
    );
  }
  if (state.step === "idle") return null;
  return (
    <p role="status" style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 14px", color: COLORS.muted }}>
      <Bot size={16} aria-hidden="true" /> Searching PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov, then reading every source we find…
    </p>
  );
}
