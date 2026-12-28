// The short summary by Claude, above the articles, for a claim MedCheck hasn't rated (api/_lib/summary.ts).
// Two to four sentences with links to their sources, and no rating. It shows only when the server says
// CLAUDE_PUBLIC_SUMMARIES is on. Nothing goes to Claude until the person, 13 or older, agrees.
import React, { useEffect, useRef, useState } from "react";
import { Bot, Info, Sparkles } from "lucide-react";
import { callApi } from "./lib/api.js";
import { isTrustedLink } from "./lib/trusted-sites.js";
import { useSummariesOn } from "./AiAnswer.jsx";
import ReportButton from "./ReportSheet.jsx";
import { COLORS, SERIF, primaryButton, secondaryButton } from "./ui.jsx";

const box = { margin: "0 0 20px", padding: "16px 18px", borderRadius: 14, background: COLORS.white, border: `1px solid ${COLORS.border}`, color: COLORS.dark, fontSize: 15, lineHeight: 1.55 };
const heading = { fontFamily: SERIF, fontSize: 18, margin: "0 0 8px", color: COLORS.dark };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const field = { minHeight: 44, padding: "0 10px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.white, color: COLORS.dark, fontSize: 16 };

// Someone who said they are under 13 isn't asked again on this device, so they can't just change the answer.
const TOO_YOUNG = "medcheck.summaries-too-young";
const wasTooYoung = () => { try { return localStorage.getItem(TOO_YOUNG) === "1"; } catch { return false; } };
const rememberTooYoung = () => { try { localStorage.setItem(TOO_YOUNG, "1"); } catch { /* storage blocked */ } };

function Agree({ onAgreed, onCancel, onTooYoung }) {
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [state, setState] = useState({ busy: false });
  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      await callApi("ai-consent", { agree: true, for: "claude", born: `${year}-${month}` });
      onAgreed();
    } catch (err) {
      if (err.message === "too_young") { rememberTooYoung(); onTooYoung(); } else setState({ busy: false, error: err.message });
    }
  };
  return (
    <form onSubmit={submit} style={box} aria-labelledby="summary-agree">
      <h3 id="summary-agree" style={heading}>Before your first AI summary</h3>
      <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
        <li>The claim you typed and the studies we found go to Claude, an AI made by Anthropic. Your name and email don't.</li>
        <li>MedCheck keeps the claim and its summary, without your name. The next person who asks can see it, and our team may check the claim, also with Claude's help, and add it to MedCheck.</li>
        <li>Anthropic normally deletes what it gets within 30 days. It can keep something longer if it breaks its safety rules.</li>
        <li>Don't type anything personal. AI can be wrong, and this isn't medical advice.</li>
      </ul>
      <fieldset style={{ border: "none", padding: 0, margin: "0 0 12px" }}>
        <legend style={{ padding: 0, marginBottom: 6, fontWeight: 600 }}>When were you born?</legend>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select aria-label="Month" required value={month} onChange={(e) => setMonth(e.target.value)} style={field}>
            <option value="">Month</option>
            {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
          </select>
          <input aria-label="Year" required inputMode="numeric" maxLength={4} placeholder="Year" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} style={{ ...field, width: 90 }} />
        </div>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>We check this once and don't save it.</p>
      </fieldset>
      {state.error && <p role="alert" style={{ color: COLORS.rust, margin: "0 0 10px" }}>{state.error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="submit" disabled={state.busy} style={primaryButton}>I agree</button>
        <button type="button" onClick={onCancel} style={secondaryButton}>Not now</button>
      </div>
    </form>
  );
}

function About({ id, onStop }) {
  return (
    <details className="tips" style={{ marginTop: 4 }}>
      <summary><Info size={15} aria-hidden="true" /> About this AI summary</summary>
      <ul style={{ fontSize: 14 }}>
        <li>Claude read the studies our search found and wrote this. A second Claude model checked each sentence against them.</li>
        <li>It can still miss or mix things up. Open a source before you share or act on it.</li>
        <li>It isn't a rating. Only the MedCheck team rates claims.</li>
        <li>For anything about your own body or feelings, talk to a doctor or an adult you trust, not an AI.</li>
      </ul>
      <button type="button" className="text-button" onClick={onStop}>Stop using AI summaries</button>
      {id && <ReportButton aiDraftId={id} />}
    </details>
  );
}

function Result({ out, onStop }) {
  if (out.status !== "summary") return <p role="status" style={box}>{out.message}</p>;
  // A link that isn't on the trusted list is never shown, but the numbers stay the same.
  const links = out.sources.map((s) => (isTrustedLink(s.url) ? s : null));
  return (
    <section aria-labelledby="summary-title" className="ai-card" style={{ margin: "0 0 20px", color: COLORS.dark, fontSize: 15, lineHeight: 1.55 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
        <h3 id="summary-title" style={{ ...heading, margin: 0 }}>In short</h3>
        <span className="ai-tag"><Bot size={14} aria-hidden="true" /> Written by AI</span>
      </div>
      <div role="status">
        {out.sentences.map((s, i) => (
          <p key={i} style={{ margin: "0 0 8px" }}>
            {s.text}
            {s.refs.map((n) => links[n - 1] && (
              <React.Fragment key={n}>{" "}
                <a href={links[n - 1].url} target="_blank" rel="noreferrer" title={links[n - 1].title} aria-label={`Source ${n}: ${links[n - 1].title} (opens in a new window)`} style={{ color: COLORS.teal, fontWeight: 700, fontSize: 13, whiteSpace: "nowrap" }}>[{n}]</a>
              </React.Fragment>
            ))}
          </p>
        ))}
      </div>
      <p style={{ margin: "12px 0 0", padding: "10px 12px", borderRadius: 12, background: COLORS.warnBg, color: COLORS.warnText, fontSize: 13 }}>{out.label}</p>
      <About id={out.id} onStop={onStop} />
    </section>
  );
}

function Steps({ claim, user, onGoToAccount, onStep }) {
  const on = useSummariesOn();
  const [state, setState] = useState({ step: "idle" });
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const byTap = useRef(false);
  useEffect(() => { if (byTap.current) onStep(); }, [state.step]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = async (tapped) => {
    byTap.current = tapped;
    setState({ step: "loading" });
    let next;
    try {
      next = { step: "done", out: await callApi("ai-answer", { claim: claim.slice(0, 200), summary: true }) };
    } catch (e) {
      next = e.message === "consent_needed" ? { step: tapped ? "agree" : "idle" } : { step: "error", error: e.message };
    }
    if (live.current) setState(next);
  };
  useEffect(() => { if (on && user && !wasTooYoung()) ask(false); }, [on, Boolean(user)]); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = async () => {
    try { await callApi("ai-consent", { agree: false }); setState({ step: "stopped" }); } catch (e) { setState({ step: "error", error: e.message }); }
  };

  if (!on) return null;
  if (state.step === "young" || wasTooYoung()) return <p role="status" style={box}>AI summaries are for people 13 and older. You can still read the articles below, or look at them with an adult.</p>;
  if (state.step === "agree") return <Agree onAgreed={() => ask(true)} onCancel={() => setState({ step: "idle" })} onTooYoung={() => setState({ step: "young" })} />;
  if (state.step === "loading") return <p role="status" style={box}>Reading the studies and writing a short summary…</p>;
  if (state.step === "done") return <Result out={state.out} onStop={stop} />;
  if (state.step === "stopped") return <p role="status" style={box}>AI summaries are off for your account. You can turn them on again after a search.</p>;
  return (
    <div style={{ margin: "0 0 20px" }}>
      <button type="button" onClick={user ? () => ask(true) : onGoToAccount} style={secondaryButton}>
        <Sparkles size={15} aria-hidden="true" /> {user ? "Get a short AI summary" : "Sign in for a short AI summary"}
      </button>
      {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
    </div>
  );
}

/** Shown once the search has found articles. Someone who already agreed gets the summary without another tap.
 *  After a tap, each step is brought into view: the browser holds the articles below in place when this
 *  part grows, which would leave the new part above the screen. */
export default function ShortSummary(props) {
  const top = useRef(null);
  return <div ref={top} style={{ scrollMarginTop: 80 }}><Steps {...props} onStep={() => top.current?.scrollIntoView({ block: "start" })} /></div>;
}
