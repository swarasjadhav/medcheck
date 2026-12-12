// The welcome screen: shown the first time MedCheck opens on a device (web and phone apps),
// and never again after "Get started". It doesn't block links people share to a claim.
import React, { useEffect, useRef } from "react";
import { BadgeCheck, MessageCircle, ImageUp, Sparkles } from "lucide-react";
import { COLORS, SANS, SERIF, Logo } from "./ui.jsx";

const KEY = "medcheck.welcomed.v1";

export function shouldShowWelcome(screen, storage = globalThis.localStorage) {
  if (screen !== "feed") return false;
  try {
    return !storage?.getItem(KEY);
  } catch {
    return false;
  }
}

const POINTS = [
  { Icon: BadgeCheck, title: "Real evidence, rated", text: "Every claim gets a rating from Strong evidence to Contradicts claim, with the studies linked." },
  { Icon: MessageCircle, title: "Ask about any claim", text: "Answers come only from PubMed and trusted health sites like the CDC, NHS and Mayo Clinic." },
  { Icon: ImageUp, title: "Check a screenshot", text: "Saw a health tip on TikTok or Instagram? Upload the post and check what it claims." },
  { Icon: Sparkles, title: "Easy to read", text: "Simpler words, other languages and read aloud. AI help is always labeled." },
];

export default function Welcome({ onDone, onAsk }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current?.focus();
    const onKey = (e) => e.key === "Escape" && finish(onDone);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const finish = (next) => {
    try {
      localStorage.setItem(KEY, new Date().toISOString());
    } catch {
      // storage blocked: the welcome may show again next time, which is harmless
    }
    next();
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="welcome">
      <div className="welcome-card">
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
          <Logo size={64} />
        </div>
        <h1 id="welcome-title" ref={heading} tabIndex={-1} style={{ fontFamily: SERIF, fontSize: 28, fontWeight: 700, color: COLORS.bg, textAlign: "center", margin: "0 0 6px", outline: "none" }}>
          Welcome to MedCheck
        </h1>
        <p style={{ fontFamily: SANS, fontSize: 15, color: "#D5E5E1", textAlign: "center", margin: "0 0 22px", lineHeight: 1.5 }}>
          What the evidence actually says about the health claims you see every day.
        </p>
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 24px" }}>
          {POINTS.map(({ Icon, title, text }) => (
            <li key={title} style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: 14 }}>
              <span aria-hidden="true" style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 10, background: "rgba(143,201,188,0.18)", display: "flex", alignItems: "center", justifyContent: "center", color: "#8FC9BC" }}>
                <Icon size={18} />
              </span>
              <span style={{ fontFamily: SANS, fontSize: 14, color: "#E9F1EF", lineHeight: 1.45 }}>
                <strong style={{ display: "block", color: COLORS.bg, fontSize: 15 }}>{title}</strong>
                {text}
              </span>
            </li>
          ))}
        </ul>
        <button className="welcome-primary" onClick={() => finish(onDone)}>Get started</button>
        <button className="welcome-secondary" onClick={() => finish(onAsk)}>Ask a question first</button>
        <p style={{ fontFamily: SANS, fontSize: 12, color: "#B8CFCA", textAlign: "center", margin: "14px 0 0" }}>
          MedCheck is for learning, not medical advice.
        </p>
      </div>
    </div>
  );
}
