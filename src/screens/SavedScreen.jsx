// The Saved part of the Library: claims the person bookmarked.
import React from "react";
import { Bookmark } from "lucide-react";
import { accountsEnabled } from "../lib/supabase.js";
import { COLORS, SANS, ClaimRow, SaveButton, secondaryButton } from "../ui.jsx";
import { WaitingList } from "../WaitingClaims.jsx";
import { UpdateNotes } from "../ResearchDetails.jsx";

export default function SavedScreen({ topics, savedIds, onOpenTopic, onToggleSave, user, syncError, onGoToAccount }) {
  // Keep the order people saved them in (newest first), and skip ids we no longer have.
  const saved = savedIds.map((id) => topics.find((t) => t.id === id)).filter(Boolean);

  return (
    <section aria-label="Saved claims">
      <p style={{ fontFamily: SANS, fontSize: 13.5, color: COLORS.muted, margin: "0 0 12px" }}>
        {user ? "Saved to your account, so they show up on all your devices." : "Saved on this device."}
      </p>

      {syncError && (
        <p role="alert" style={{ fontFamily: SANS, fontSize: 13, color: COLORS.rust, margin: "0 0 14px" }}>
          {syncError}
        </p>
      )}

      <UpdateNotes topics={topics} savedIds={savedIds} onOpenTopic={onOpenTopic} />
      <WaitingList topics={topics} />

      {saved.length === 0 ? (
        <p className="empty-note" style={{ display: "flex", gap: 10 }}>
          <Bookmark size={18} color={COLORS.primary} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Nothing saved yet. Tap <strong>Save</strong> on any claim to keep it here.</span>
        </p>
      ) : (
        saved.map((t) => (
          <ClaimRow
            key={t.id}
            topic={t}
            onOpen={onOpenTopic}
            trailing={<SaveButton topic={t} saved onToggle={onToggleSave} compact />}
          />
        ))
      )}

      {accountsEnabled && !user && (
        <div style={{ marginTop: 18, fontFamily: SANS, fontSize: 13.5, color: COLORS.muted, lineHeight: 1.5 }}>
          <p style={{ margin: "0 0 10px" }}>Sign in to keep your saved claims on your phone and laptop.</p>
          <button onClick={onGoToAccount} style={secondaryButton}>
            Sign in or create an account
          </button>
        </div>
      )}
    </section>
  );
}
