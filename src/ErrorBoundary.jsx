// Shows a plain message instead of a blank page if a screen crashes.
import React from "react";
import { COLORS, SANS, SERIF, primaryButton } from "./ui.jsx";

const CONTACT_EMAIL = "medcheck.contact@gmail.com";

export default class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  restart = () => {
    try {
      // Only the saved copy of the claims, which downloads again. Saved claims and settings stay.
      localStorage.removeItem("medcheck.claims.v1");
    } catch {
      // storage blocked: reloading is still worth a try
    }
    window.location.assign("/");
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 24, textAlign: "center", fontFamily: SANS, fontSize: 15, lineHeight: 1.6, color: COLORS.dark, background: COLORS.bg }}>
        <h1 style={{ fontFamily: SERIF, fontSize: 22, margin: 0 }}>Something went wrong</h1>
        <p style={{ margin: 0, maxWidth: 420 }}>
          MedCheck ran into a problem on our side. Your saved claims are safe. If it keeps happening, email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: COLORS.teal }}>{CONTACT_EMAIL}</a>.
        </p>
        <button onClick={this.restart} style={primaryButton}>Restart MedCheck</button>
      </main>
    );
  }
}
