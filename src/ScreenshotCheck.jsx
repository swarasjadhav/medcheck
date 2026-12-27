// The screenshot checker: pick a screenshot of a social media post (or take a photo of one), the AI
// reads the health claims in it, and the person picks one to check like any search. The picture is
// shrunk on the device first, isn't saved, and nothing is sent before the person agrees.
// Every button here is type="button": in Ask this sits inside the chat form, where a plain button
// would be the one Enter presses.
import React, { useRef, useState } from "react";
import { Bot, ImageUp } from "lucide-react";
import { callApi } from "./lib/api.js";
import { shrinkImage } from "./lib/image.js";
import { ConsentBox, agreeToAi } from "./AiAnswer.jsx";
import { COLORS, SANS, secondaryButton } from "./ui.jsx";

export default function ScreenshotCheck({ user, onGoToAccount, onPick, compact = false, aiOn = true }) {
  const input = useRef(null);
  const [state, setState] = useState({ step: "idle" });

  const send = async (picture) => {
    setState({ step: "reading", picture });
    try {
      const out = await callApi("ai-screenshot", picture);
      setState({ step: "done", out });
    } catch (e) {
      if (e.message === "consent_needed") setState({ step: "consent", picture });
      else setState({ step: "error", error: e.message });
    }
  };
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      await send(await shrinkImage(file));
    } catch {
      setState({ step: "error", error: "That picture couldn't be opened. Please try a JPG or PNG screenshot." });
    }
  };

  if (!aiOn) {
    // Shown, not hidden, so people know the feature exists.
    return (
      <div style={{ fontFamily: SANS, fontSize: 13, color: COLORS.muted }}>
        <button type="button" style={{ ...secondaryButton, minHeight: 44, opacity: 0.6, cursor: "default" }} disabled aria-describedby="shot-off" aria-label={compact ? "Check a screenshot of a post (paused)" : undefined}>
          <ImageUp size={15} aria-hidden="true" style={{ marginRight: compact ? 0 : 6, verticalAlign: "-2px" }} />
          {!compact && "Check a screenshot of a post"}
        </button>
        {!compact && <p id="shot-off" style={{ margin: "4px 0 0" }}>The screenshot checker is paused while we choose a new AI service. You can type the claim instead.</p>}
        {compact && <span id="shot-off" className="sr-only">The screenshot checker is paused while we choose a new AI service.</span>}
      </div>
    );
  }
  if (!user) {
    return (
      <button type="button" style={{ ...secondaryButton, minHeight: 44 }} onClick={onGoToAccount} aria-label={compact ? "Sign in to check a screenshot" : undefined}>
        <ImageUp size={15} aria-hidden="true" style={{ marginRight: compact ? 0 : 6, verticalAlign: "-2px" }} />
        {!compact && "Sign in to check a screenshot"}
      </button>
    );
  }

  return (
    <div style={{ fontFamily: SANS, fontSize: 14, color: COLORS.dark }}>
      <input ref={input} type="file" accept="image/*" onChange={choose} className="sr-only" tabIndex={-1} aria-hidden="true" />
      {state.step !== "consent" && (
        <button type="button"
          style={{ ...secondaryButton, minHeight: 44 }}
          onClick={() => input.current?.click()}
          disabled={state.step === "reading"}
          aria-label={compact ? "Check a screenshot of a post" : undefined}
        >
          <ImageUp size={15} aria-hidden="true" style={{ marginRight: compact ? 0 : 6, verticalAlign: "-2px" }} />
          {!compact && (state.step === "reading" ? "Reading the screenshot…" : "Check a screenshot of a post")}
        </button>
      )}
      <div aria-live="polite">
        {state.step === "reading" && compact && <p style={{ margin: "6px 0 0", color: COLORS.muted }}>Reading the screenshot…</p>}
        {state.step === "consent" && (
          <ConsentBox
            onAgree={async () => {
              try {
                await agreeToAi();
                await send(state.picture);
              } catch (e) {
                setState({ step: "error", error: e.message });
              }
            }}
            onCancel={() => setState({ step: "idle" })}
          />
        )}
        {state.step === "error" && <p role="alert" style={{ color: COLORS.rust, margin: "6px 0 0" }}>{state.error}</p>}
        {state.step === "done" && state.out.status !== "claims" && <p role="status" style={{ margin: "8px 0 0" }}>{state.out.message}</p>}
        {state.step === "done" && state.out.status === "claims" && (
          <div style={{ marginTop: 10 }}>
            <p style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: "0 0 6px", padding: "3px 10px", borderRadius: 999, background: COLORS.chip, fontSize: 12, fontWeight: 700 }}>
              <Bot size={13} aria-hidden="true" /> {state.out.label}
            </p>
            <p style={{ margin: "0 0 8px" }}>The post seems to claim this. Pick one to check:</p>
            {state.out.claims.map((c) => (
              <button type="button"
                key={c}
                onClick={() => { setState({ step: "idle" }); onPick(c); }}
                style={{ display: "block", width: "100%", textAlign: "left", background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: "10px 12px", marginBottom: 8, minHeight: 44, cursor: "pointer", fontFamily: SANS, fontSize: 15, color: COLORS.dark }}
              >
                "{c}"
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
