// "Tell me when it's ready" for claims waiting on a MedCheck team member, the note that says a
// waited-for claim is ready, and the list of claims still waiting (on the Saved screen).
// Everything is kept on this device (src/lib/waiting-claims.js). There are no emails or phone
// notifications: the note shows the next time the person opens MedCheck here.
import React, { useEffect, useState } from "react";
import { Bell, BellRing, X } from "lucide-react";
import { addWaiting, isWaiting, readWaiting, readyClaims, removeWaiting } from "./lib/waiting-claims.js";
import { COLORS, SANS, SectionLabel, primaryButton, secondaryButton } from "./ui.jsx";

/** The device's waiting list, kept up to date when any screen changes it. */
export function useWaiting() {
  const [list, setList] = useState(readWaiting);
  useEffect(() => {
    const update = () => setList(readWaiting());
    window.addEventListener("medcheck-waiting", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("medcheck-waiting", update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return list;
}

export function NotifyButton({ claimId, claim }) {
  const [on, setOn] = useState(() => (claimId ? isWaiting(claimId) : false));
  if (!claimId) return null;
  if (on) {
    return (
      <p role="status" style={{ fontFamily: SANS, fontSize: 13.5, lineHeight: 1.5, color: COLORS.dark, margin: "10px 0 0", display: "flex", gap: 8 }}>
        <BellRing size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2, color: COLORS.teal }} />
        <span>
          We'll show a note in MedCheck on this device when the team approves it. If the team can't confirm the evidence, it won't
          be added. You can stop waiting on the Saved tab.
        </span>
      </p>
    );
  }
  return (
    <button
      type="button"
      style={{ ...secondaryButton, marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6 }}
      onClick={() => setOn(addWaiting(claimId, claim))}
    >
      <Bell size={15} aria-hidden="true" /> Tell me when it's ready
    </button>
  );
}

/** Shown at the top of the app when a claim the person waited for has been approved. */
export function ReadyNotes({ topics, onOpenTopic }) {
  const waiting = useWaiting();
  const ready = readyClaims(waiting, topics);
  if (!ready.length) return null;
  return (
    <div style={{ padding: "12px 20px 0", display: "grid", gap: 8 }}>
      {ready.map((r) => (
        <div
          key={r.claimId}
          role="status"
          style={{ background: COLORS.white, border: `1px solid ${COLORS.teal}`, borderRadius: 12, padding: "12px 14px", fontFamily: SANS }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: COLORS.dark }}>
              <BellRing size={15} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 6, color: COLORS.teal }} />
              The rating you asked about is ready: <strong>{r.topic.claim}</strong>
            </p>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => removeWaiting(r.claimId)}
              style={{ background: "none", border: "none", padding: 4, cursor: "pointer", color: COLORS.muted, minWidth: 32, minHeight: 32 }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            style={{ ...primaryButton, marginTop: 8 }}
            onClick={() => { removeWaiting(r.claimId); onOpenTopic(r.topic); }}
          >
            See the rating
          </button>
        </div>
      ))}
    </div>
  );
}

/** Saved tab: claims still waiting for the team, with a way to stop waiting. */
export function WaitingList({ topics }) {
  const waiting = useWaiting();
  const ready = new Set(readyClaims(waiting, topics).map((r) => r.claimId));
  const still = waiting.filter((w) => !ready.has(w.claimId));
  if (!still.length) return null;
  return (
    <section style={{ marginBottom: 18 }}>
      <SectionLabel>Waiting for our team</SectionLabel>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
        {still.map((w) => (
          <li
            key={w.claimId}
            style={{ background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 12, padding: "10px 14px", fontFamily: SANS, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}
          >
            <span style={{ fontSize: 14, lineHeight: 1.45, color: COLORS.dark }}>
              {w.claim}
              <span style={{ display: "block", fontSize: 12.5, color: COLORS.muted }}>
                Asked {new Date(w.askedAt).toLocaleDateString()}
              </span>
            </span>
            <button type="button" style={secondaryButton} onClick={() => removeWaiting(w.claimId)}>Stop waiting</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
