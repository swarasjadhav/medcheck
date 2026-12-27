// "Simpler words" and "Read in another language" for a reviewed claim or a checked AI answer.
// The server rewrites only text MedCheck already shows, a second AI checks it means the same,
// and anything that doesn't pass stays in English. Always labeled as AI.
import React, { useState } from "react";
import { Bot, Languages, Sparkles, X } from "lucide-react";
import { getApi } from "./lib/api.js";
import { COLORS, SANS, SERIF, secondaryButton } from "./ui.jsx";

export const LANGUAGE_NAMES = {
  es: "Español (Spanish)",
  zh: "中文 (Chinese)",
  vi: "Tiếng Việt (Vietnamese)",
  tl: "Tagalog",
  ko: "한국어 (Korean)",
  ar: "العربية (Arabic)",
  fr: "Français (French)",
  hi: "हिन्दी (Hindi)",
};

const HEADINGS = {
  claim: "The claim",
  short: "In short",
  explanation: "What the evidence says",
  limitations: "Limitations",
  would_change: "What would change this conclusion",
  caution: "Safety warning",
};
const heading = (key) => HEADINGS[key] || (key.startsWith("limitation_") ? "Limits of this evidence" : null);

export default function RewriteTools({ target }) {
  const [state, setState] = useState({ step: "idle" });
  const [lang, setLang] = useState("");

  const run = async (params, title) => {
    setState({ step: "loading", title });
    try {
      const out = await getApi("ai-rewrite", { ...params, ...target });
      setState({ step: "done", out, title });
    } catch (e) {
      setState({ step: "error", error: e.message });
    }
  };

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <button style={{ ...secondaryButton, minHeight: 44 }} onClick={() => run({ kind: "simple" }, "In simpler words")} disabled={state.step === "loading"}>
          <Sparkles size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-2px" }} />
          Simpler words
        </button>
        <label htmlFor="rewrite-lang" className="sr-only">Read in another language</label>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${COLORS.border}`, borderRadius: 999, padding: "0 6px 0 12px", minHeight: 44, background: COLORS.white }}>
          <Languages size={14} aria-hidden="true" color={COLORS.muted} />
          <select
            id="rewrite-lang"
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              if (e.target.value) run({ kind: "translate", lang: e.target.value }, LANGUAGE_NAMES[e.target.value]);
            }}
            disabled={state.step === "loading"}
            style={{ border: "none", background: "transparent", fontFamily: SANS, fontSize: 14, color: COLORS.dark, minHeight: 42 }}
          >
            <option value="">Read in…</option>
            {Object.entries(LANGUAGE_NAMES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
      </div>
      <div aria-live="polite">
        {state.step === "loading" && <p style={{ fontFamily: SANS, fontSize: 13, color: COLORS.muted, margin: "8px 0 0" }}>The AI is rewriting this… it can take a few seconds.</p>}
        {state.step === "error" && <p role="alert" style={{ fontFamily: SANS, fontSize: 13, color: COLORS.rust, margin: "8px 0 0" }}>{state.error}</p>}
        {state.step === "done" && (
          <RewritePanel out={state.out} title={state.title} onClose={() => { setState({ step: "idle" }); setLang(""); }} />
        )}
      </div>
    </div>
  );
}

function RewritePanel({ out, title, onClose }) {
  const rtl = out.lang === "ar";
  const anyKept = out.blocks.some((b) => !b.ai && !b.checked);
  return (
    <section
      aria-label={title}
      lang={out.lang}
      dir={rtl ? "rtl" : "ltr"}
      style={{ marginTop: 10, background: COLORS.rewriteBg, border: `1px solid ${COLORS.rewriteLine}`, borderRadius: 12, padding: "12px 14px", fontFamily: SANS, color: COLORS.dark }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }} dir="ltr">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, background: COLORS.white, fontSize: 12, fontWeight: 700 }}>
          <Bot size={13} aria-hidden="true" /> {out.label}
        </span>
        <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", minWidth: 44, minHeight: 44, cursor: "pointer", color: COLORS.muted }}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {out.blocks.map((b) => (
        <div key={b.key} style={{ marginBottom: 10 }} lang={b.ai || b.checked ? out.lang : "en"}>
          {heading(b.key) && <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.muted, marginBottom: 2 }}>{heading(b.key)}</div>}
          <p style={{ margin: 0, fontFamily: b.key === "claim" ? SERIF : SANS, fontSize: 15, lineHeight: 1.6 }}>
            {b.text}
            {!b.ai && !b.checked && <span style={{ color: COLORS.muted, fontSize: 12 }}> (kept as written)</span>}
          </p>
        </div>
      ))}
      <p style={{ fontSize: 12, color: COLORS.muted, margin: 0 }} dir="ltr">
        {out.label === "Translated and checked by the MedCheck team"
          ? "A fluent speaker on the team checked this translation."
          : `Rewritten by AI from the text on this page, and checked by a second AI. No person reviewed it.${anyKept ? " Parts the check wasn't sure about are kept as written." : ""} The original is the one that counts.`}
      </p>
    </section>
  );
}
