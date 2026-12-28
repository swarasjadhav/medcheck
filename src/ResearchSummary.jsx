// For a claim the team hasn't reviewed: every source MedCheck's code found (PubMed, Europe PMC,
// MedlinePlus, ClinicalTrials.gov), each with an AI summary of what it found, and an overall summary
// that cites them by number (api/_lib/digest.ts). Off-topic results are left out by the AI and the
// list says how many. Without AI (switched off, or not signed in) it shows the plain source list.
import React, { useEffect, useState } from "react";
import { Bot, Sparkles } from "lucide-react";
import { callApi } from "./lib/api.js";
import AiAnswer, { ConsentBox, agreeToAi } from "./AiAnswer.jsx";
import ShortSummary from "./ShortSummary.jsx";
import SourceResults from "./SourceResults.jsx";
import { IncompleteNote, ResearchFolds } from "./ResearchDetails.jsx";
import { isTrustedLink } from "./lib/trusted-sites.js";
import { ASSISTANT_NAME } from "./lib/assistant.js";
import { COLORS, LEVEL_COLORS, SANS, SectionLabel, bigActionButton, primaryButton } from "./ui.jsx";

export const FINDING_LABELS = {
  supports: { text: "Supports the claim", color: LEVEL_COLORS.strong.text },
  contradicts: { text: "Goes against the claim", color: LEVEL_COLORS.contradicts.text },
  no_effect: { text: "Found no effect", color: LEVEL_COLORS.contradicts.text },
  mixed: { text: "Mixed results", color: LEVEL_COLORS.unclear.text },
  unclear: { text: "Doesn't say clearly", color: LEVEL_COLORS.unclear.text },
};

const SOURCE_NAMES = { PubMed: "PubMed", "Europe PMC": "Europe PMC", MedlinePlus: "MedlinePlus (NIH)", "ClinicalTrials.gov": "ClinicalTrials.gov", "Health website": "Trusted health website" };
/** Numbered citations that jump to the source in the list below. */
export function Refs({ refs, prefix = "src" }) {
  if (!refs?.length) return null;
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      {" ["}
      {refs.map((n, i) => (
        <React.Fragment key={n}>
          {i > 0 && ", "}
          <a href={`#${prefix}-${n}`} aria-label={`Source ${n}`} style={{ color: COLORS.teal, fontWeight: 700 }}
            onClick={(e) => { e.preventDefault(); document.getElementById(`${prefix}-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
            {n}
          </a>
        </React.Fragment>
      ))}
      {"]"}
    </span>
  );
}

function SourceItems({ list, start }) {
  if (!list.length) return null;
  return (
    <ol start={start} style={{ margin: "0 0 8px", paddingLeft: 22 }}>
      {list.map((s, i) => {
        const f = FINDING_LABELS[s.finding];
        return (
          <li key={`${s.url}-${i}`} id={`src-${start + i}`} style={{ marginBottom: 12, scrollMarginTop: 80 }}>
            {s.url ? (
              <>
                <a href={s.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontWeight: 600 }}>{s.title}</a>
                <span className="sr-only"> (opens in a new window)</span>
              </>
            ) : <span style={{ fontWeight: 600 }}>{s.title}</span>}
            <div style={{ fontSize: 12.5, color: COLORS.muted }}>{[SOURCE_NAMES[s.source], s.detail].filter(Boolean).join(" · ")}</div>
            {f && <div style={{ fontSize: 12, fontWeight: 700, color: f.color, margin: "2px 0" }}>{f.text}</div>}
            {s.summary && <p style={{ margin: 0 }}>{s.summary}</p>}
          </li>
        );
      })}
    </ol>
  );
}

/** onAsk(claim): when given, a vague question gets a button to ask the clearer version instead. */
export function DigestView({ out, onAsk = null, folds = true, claim = "" }) {
  // Numbering must match the server's, so a link that isn't trusted is hidden but keeps its number.
  const sources = (out.sources || []).map((s) => (isTrustedLink(s.url) ? s : { ...s, url: null }));
  return (
    <div role="status">
      <IncompleteNote text={out.incomplete} />
      {out.intro && <p style={{ margin: "0 0 8px", fontWeight: 600 }}>{out.intro}</p>}
      {out.better_claim && (
        <div style={{ margin: "0 0 10px", padding: "10px 12px", background: COLORS.tipBg, borderRadius: 10, fontSize: 14 }}>
          <strong>Tip:</strong> your question is pretty broad, so I'm answering it in general. For a sharper answer, try: "{out.better_claim}"
          {onAsk && (
            <div><button type="button" onClick={() => onAsk(out.better_claim)} style={{ ...primaryButton, marginTop: 8 }}>Ask that instead</button></div>
          )}
        </div>
      )}
      {out.overall?.length > 0 && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
            <h3 className="section-heading" style={{ margin: 0, fontSize: 16 }}>Summary of the research</h3>
            <span className="ai-tag"><Bot size={14} aria-hidden="true" /> Written by AI</span>
          </div>
          {out.overall.map((l, i) => <p key={i} style={{ margin: "0 0 6px", color: COLORS.dark }}>{l.text}<Refs refs={l.refs} /></p>)}
        </>
      )}
      <p style={{ margin: "4px 0 10px", fontSize: 12.5, color: COLORS.muted, fontStyle: "italic" }}>{out.label}</p>
      {sources.some((s) => s.direct) && <SectionLabel>Sources that test this claim</SectionLabel>}
      <SourceItems list={sources.filter((s) => s.direct)} start={1} />
      {sources.some((s) => !s.direct) && (
        <>
          <SectionLabel>Related research</SectionLabel>
          <p style={{ margin: "0 0 6px", fontSize: 12.5, color: COLORS.muted }}>
            These don't test this exact claim, but test something close (like the same ingredient, or the same problem). They're indirect evidence.
          </p>
        </>
      )}
      <SourceItems list={sources.filter((s) => !s.direct)} start={sources.filter((s) => s.direct).length + 1} />
      {out.left_out > 0 && (
        <p style={{ margin: "0 0 6px", fontSize: 12.5, color: COLORS.muted }}>
          {out.left_out} other {out.left_out === 1 ? "result was" : "results were"} found but weren't about this claim or anything close to it, so {out.left_out === 1 ? "it's" : "they're"} left out.
        </p>
      )}
      {folds && <ResearchFolds research={out.research} claim={claim} />}
      <p style={{ margin: 0, fontSize: 12, color: COLORS.muted }}>
        Sources found by MedCheck's own code, searching the databases directly and trusted health websites (web results from Tavily). Courtesy of the U.S. National Library of Medicine; health topic summaries from MedlinePlus.gov; search results from Europe PMC. Summaries by {ASSISTANT_NAME}, MedCheck's AI guide. AI can be wrong. For education only, not medical advice.
      </p>
    </div>
  );
}

/** The main action, at the top of the results: big and bold, so it's the first thing people see. */
function BigButton({ onClick, children, busy = false }) {
  return (
    <button style={{ ...bigActionButton, opacity: busy ? 0.75 : 1 }} onClick={onClick} disabled={busy}>
      <Sparkles size={20} aria-hidden="true" /> {children}
    </button>
  );
}

export default function ResearchSummary({ query, searchNow = false, user, aiOn, onGoToAccount, topics = [], onOpenTopic, onClaimsAdded, extra = null }) {
  const claim = query.trim();
  const [state, setState] = useState({ step: "idle" });
  const [found, setFound] = useState(false);
  useEffect(() => setState({ step: "idle" }), [claim]);
  const long = claim.split(/\s+/).length >= 2 && claim.length >= 5;

  const summarize = async () => {
    setState({ step: "loading" });
    try {
      const out = await callApi("ai-answer", { claim: claim.slice(0, 200), digest: true });
      setState({ step: "done", out });
    } catch (e) {
      setState(e.message === "consent_needed" ? { step: "consent" } : { step: "error", error: e.message });
    }
  };
  const top = { margin: "0 0 16px" };

  let action = null;
  if (aiOn && long && !user) {
    action = (
      <div style={top}>
        <BigButton onClick={onGoToAccount}>Sign in so {ASSISTANT_NAME} can summarize and rate this</BigButton>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>The AI reads every source below, explains what each one found, and rates the claim.</p>
      </div>
    );
  } else if (aiOn && long && (state.step === "idle" || state.step === "error")) {
    action = (
      <div style={top}>
        <BigButton onClick={summarize}>Ask {ASSISTANT_NAME} to summarize these sources and rate the claim</BigButton>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>The AI reads every source below, explains what each one found, and leaves out the ones that aren't about this claim.</p>
        {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
      </div>
    );
  } else if (state.step === "loading") {
    action = <div style={top}><BigButton busy>{ASSISTANT_NAME} is reading every source… about 30 seconds</BigButton></div>;
  } else if (state.step === "consent") {
    action = (
      <div style={top}>
        <ConsentBox
          onAgree={async () => { try { await agreeToAi(); await summarize(); } catch (e) { setState({ step: "error", error: e.message }); } }}
          onCancel={() => setState({ step: "idle" })}
        />
      </div>
    );
  }

  if (state.step === "done") {
    const out = state.out;
    return (
      <div style={{ marginBottom: 14, fontFamily: SANS }}>
        {/* The checked rating starts at once: the person already asked for it with the big button. */}
        {out.status === "digest" && out.direct_count > 0 && !out.incomplete && (
          <div style={{ marginBottom: 32 }}>
            <AiAnswer query={query} user={user} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} autoStart />
          </div>
        )}
        {out.status === "digest" && out.direct_count === 0 && (
          <p role="status" style={{ margin: "0 0 12px", padding: "10px 12px", background: COLORS.chip, borderRadius: 10 }}>
            We didn't find a study that tested this exact claim, so there's no rating. Below is the closest related research, which is indirect evidence.
          </p>
        )}
        {out.status === "digest" && <DigestView out={out} claim={claim} />}
        {out.status === "incomplete_search" && <IncompleteNote text={out.message} onRetry={summarize} />}
        {out.status !== "digest" && out.status !== "incomplete_search" && out.message && <p role="status" style={{ margin: "0 0 8px" }}>{out.message}</p>}
        {out.status === "advice" && <p role="status" style={{ margin: 0 }}>This sounds like a question about your own health, so we don't search for it. Please ask a doctor or pharmacist.</p>}
        {(out.status === "links" || out.status === "not_enough") && <SourceResults query={query} extra={extra} />}
        {out.status === "digest" && extra}
      </div>
    );
  }
  return (
    <>
      {action}
      {!aiOn && found && <ShortSummary key={claim} claim={claim} user={user} onGoToAccount={onGoToAccount} />}
      <SourceResults query={query} searchNow={searchNow} onFound={setFound} extra={extra} />
    </>
  );
}
