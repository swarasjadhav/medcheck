// Fact Check: search the claims we've reviewed.
import React, { useMemo, useState } from "react";
import SubmitClaim from "../SubmitClaim.jsx";
import { Search, ExternalLink, Lightbulb } from "lucide-react";
import { sameClaims, searchTopics } from "../lib/search.js";
import { COLORS, SANS, SERIF, ClaimRow, ScreenTitle, SectionLabel, secondaryButton } from "../ui.jsx";
import { requestClaim } from "../lib/reports.js";
import AiAnswer, { useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import SourceResults from "../SourceResults.jsx";

// Shown when we haven't reviewed a claim, so people can check it themselves.
const CHECK_IT_YOURSELF = [
  "Who is making the claim, and are they selling something?",
  "Does it link to a study, or just to another post?",
  "Is it one small study, or a review of many studies?",
  "Was it tested in people, or only in animals or cells?",
];

function AskTheTeam({ query }) {
  const [state, setState] = React.useState({ step: "idle" });
  if (!query || query.trim().length < 5) return null;
  const send = async () => {
    setState({ step: "sending" });
    try {
      await requestClaim(query.slice(0, 200));
      setState({ step: "sent" });
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };
  if (state.step === "sent") return <p role="status" style={{ margin: "12px 0 0" }}>Thanks. We've added it to the list of claims to check.</p>;
  return (
    <div style={{ marginTop: 12 }}>
      <button onClick={send} disabled={state.step === "sending"} style={secondaryButton}>
        {state.step === "sending" ? "Sending…" : "Ask the team to check this claim"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

function NotReviewedCard({ query, closeOnly, aiOn, user, onGoToAccount, topics, onOpenTopic, onClaimsAdded }) {
  return (
    <div
      style={{
        padding: "20px 18px",
        fontFamily: SANS,
        color: "#5C574F",
        fontSize: 14,
        lineHeight: 1.6,
        background: COLORS.white,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 12,
        marginBottom: 16,
      }}
    >
      <h2 style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: COLORS.dark, margin: "0 0 6px" }}>
        This claim isn't in MedCheck yet
      </h2>
      <SourceResults query={query} />
      {aiOn ? (
        <>
          <p style={{ margin: "0 0 10px" }}>
            The AI can read the studies from PubMed and trusted health sites on this claim, then give you a summary
            and a rating. It only uses the articles it was given, and every sentence names its source.
          </p>
          <div style={{ marginBottom: 14 }}>
            <AiAnswer query={query} user={user} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />
          </div>
        </>
      ) : (
        <p style={{ margin: "0 0 12px" }}>
          That doesn't mean it's true or false. Searching trusted health sites with AI isn't turned on in this version of the app yet.
        </p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: COLORS.dark, marginBottom: 6 }}>
        <Lightbulb size={15} aria-hidden="true" /> Check it yourself
      </div>
      <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
        {CHECK_IT_YOURSELF.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
      <a
        href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(query.trim())}`}
        target="_blank"
        rel="noreferrer"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, color: COLORS.teal, fontWeight: 600 }}
      >
        Search PubMed for it <ExternalLink size={14} aria-hidden="true" />
        <span className="sr-only">(opens in a new window)</span>
      </a>
      <AskTheTeam query={query} />
    </div>
  );
}

export default function FactCheckScreen({ topics, onOpenTopic, user = null, onGoToAccount, initialQuery = "", onClaimsAdded }) {
  const [query, setQuery] = useState(initialQuery);
  const aiOn = useAiAnswersOn();

  const { results, closeOnly, searched } = useMemo(() => {
    if (!query.trim()) return { results: topics, closeOnly: false, searched: false };
    const found = searchTopics(topics, query);
    // A question of two or more words that isn't really the same claim as any we have ("does
    // orange juice make you orange") gets the AI offer, with the closest claims under it.
    const notTheSame = found.queryWords.length >= 2 && sameClaims(topics, query).length === 0;
    return { ...found, closeOnly: found.closeOnly || (found.results.length > 0 && notTheSame), searched: true };
  }, [query, topics]);

  const nothingFound = searched && results.length === 0;

  return (
    <div style={{ flex: 1, overflowY: "auto", background: COLORS.bg }}>
      <div style={{ padding: "20px 20px 8px" }}>
        <ScreenTitle title="Check a claim" subtitle="Search a health claim you've heard to see what the evidence says." />
        <label htmlFor="claim-search" className="sr-only">
          Search health claims
        </label>
        <div
          className="search-box"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: COLORS.white,
            border: `1px solid ${COLORS.border}`,
            borderRadius: 12,
            padding: "10px 14px",
          }}
        >
          <Search size={17} color={COLORS.muted} aria-hidden="true" />
          <input
            id="claim-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. vitamin C, wet hair, energy drinks"
            autoComplete="off"
            enterKeyHint="search"
            style={{
              border: "none",
              outline: "none",
              flex: 1,
              fontFamily: SANS,
              fontSize: 16, // 16px stops iPhones from zooming in on the box
              background: "transparent",
              color: COLORS.dark,
            }}
          />
        </div>
        <div style={{ marginTop: 10 }}>
          <ScreenshotCheck aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} onPick={setQuery} />
        </div>
      </div>

      <div style={{ padding: "8px 20px 20px" }}>
        <p role="status" aria-live="polite" className="sr-only">
          {searched ? (nothingFound ? "No reviewed claims match." : `${results.length} claims found.`) : ""}
        </p>
        {(nothingFound || closeOnly) && <NotReviewedCard query={query} closeOnly={closeOnly} aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} topics={topics} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />}
        {searched && results.length > 0 && !closeOnly && <SectionLabel>Claims we've reviewed</SectionLabel>}
        {/* Loosely similar claims answer a different question, so they're left out. */}
        {(closeOnly ? [] : results).map((t) => (
          <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />
        ))}
        <SubmitClaim aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} onOpenTopic={onOpenTopic} onClaimsAdded={onClaimsAdded} />
      </div>
    </div>
  );
}
