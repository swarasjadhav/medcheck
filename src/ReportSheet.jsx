// The "Report" button and form, on every claim and every AI draft.
import React, { useState } from "react";
import { Flag } from "lucide-react";
import { REPORT_REASONS, sendReport } from "./lib/reports.js";
import { COLORS, SANS, SERIF, primaryButton, secondaryButton } from "./ui.jsx";

export default function ReportButton({ claimId = null, aiDraftId = null }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("wrong");
  const [details, setDetails] = useState("");
  const [state, setState] = useState("idle"); // idle | sending | sent | error
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setState("sending");
    try {
      await sendReport({ claimId, aiDraftId, reason, details });
      setState("sent");
    } catch (err) {
      setError(err.message);
      setState("error");
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{ ...secondaryButton, display: "inline-flex", alignItems: "center", gap: 6, marginTop: 14 }}
      >
        <Flag size={14} aria-hidden="true" /> Report this content
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Report this content"
      style={{ background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: 16, marginTop: 14, fontFamily: SANS }}
    >
      <h2 style={{ fontFamily: SERIF, fontSize: 16, margin: "0 0 10px", color: COLORS.dark }}>Report this content</h2>
      {state === "sent" ? (
        <p role="status" style={{ margin: 0, fontSize: 14, color: COLORS.body }}>
          Thanks. Someone on the MedCheck team will check it. If we change this page, the change is listed on
          the page under "What changed", so anyone can see what we fixed.
        </p>
      ) : (
        <>
          <fieldset style={{ border: "none", padding: 0, margin: "0 0 10px" }}>
            <legend style={{ fontSize: 13, color: COLORS.muted, marginBottom: 6 }}>What's the problem?</legend>
            {REPORT_REASONS.map((r) => (
              <label key={r.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, padding: "4px 0", minHeight: 44 }}>
                <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
                {r.label}
              </label>
            ))}
          </fieldset>
          <label style={{ display: "block", fontSize: 13, color: COLORS.muted }}>
            {reason === "missing_study"
              ? "Paste a link to the study or page, if you have one (optional)"
              : "Anything else we should know? (optional)"}
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={1000}
              rows={3}
              style={{ display: "block", width: "100%", marginTop: 4, fontFamily: SANS, fontSize: 14, borderRadius: 8, border: `1px solid ${COLORS.border}`, padding: 8, boxSizing: "border-box" }}
            />
          </label>
          {state === "error" && (
            <p role="alert" style={{ color: COLORS.rust, fontSize: 13 }}>
              {error}
            </p>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="submit" disabled={state === "sending"} style={primaryButton}>
              {state === "sending" ? "Sending…" : "Send report"}
            </button>
            <button type="button" onClick={() => setOpen(false)} style={secondaryButton}>
              Cancel
            </button>
          </div>
        </>
      )}
    </form>
  );
}
