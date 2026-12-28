// Account: sign in, create an account, reset or change a password, sign out, delete the account,
// plus links about MedCheck. Uses Supabase email + password accounts.
import React, { useEffect, useState } from "react";
import { ChevronRight, Moon, LogOut, Trash2, ExternalLink, KeyRound, ClipboardCheck } from "lucide-react";
import { supabase, accountsEnabled } from "../lib/supabase.js";
import { WEBSITE_URL, publicOrigin, isNativeApp } from "../config.js";
import { getTextSize, setTextSize, TEXT_SIZES } from "../lib/text-size.js";
import { INTERESTS, readInterests } from "../lib/interests.js";
import { resetFeed } from "./FeedScreen.jsx";
import { InterestSheet } from "../InterestPicker.jsx";
import { isDarkMode, setDarkMode } from "../lib/theme.js";
import { canSpeak, getVoiceChoice, loadVoices, pickVoice, rankVoices, setVoiceChoice, speak, stopSpeaking } from "../lib/speech.js";
import { COLORS, SANS, SERIF, Disclaimer, ScreenTitle, SectionLabel, Skeleton, primaryButton, secondaryButton } from "../ui.jsx";

const MIN_PASSWORD = 8;

// Supabase's error messages, reworded for people.
function friendlyError(error) {
  const message = (error && error.message) || "Something went wrong. Please try again.";
  if (/invalid login credentials/i.test(message)) return "That email and password don't match. Try again or reset your password.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first. Check your inbox for the link we sent.";
  if (/already registered|already been registered/i.test(message)) return "There's already an account with that email. Try signing in instead.";
  if (/rate limit|too many/i.test(message)) return "Too many tries. Please wait a few minutes and try again.";
  if (/network|fetch/i.test(message)) return "Couldn't reach MedCheck. Check your internet connection.";
  return message;
}

const card = {
  background: COLORS.white,
  border: "none",
  borderRadius: 16,
  boxShadow: "var(--shadow)",
  padding: 18,
  marginBottom: 16,
};

const inputStyle = {
  width: "100%",
  padding: "11px 12px",
  borderRadius: 10,
  border: `1px solid ${COLORS.border}`,
  fontFamily: SANS,
  fontSize: 16, // 16px stops iPhones from zooming in
  color: COLORS.dark,
  background: COLORS.white,
  marginBottom: 12,
};

const labelStyle = { display: "block", fontFamily: SANS, fontSize: 13, fontWeight: 600, color: COLORS.dark, marginBottom: 5 };

function Message({ kind, children }) {
  if (!children) return null;
  const color = kind === "error" ? COLORS.rust : COLORS.teal;
  return (
    <p role={kind === "error" ? "alert" : "status"} style={{ fontFamily: SANS, fontSize: 13.5, lineHeight: 1.5, color, margin: "0 0 12px" }}>
      {children}
    </p>
  );
}

function LegalLink({ path, children }) {
  if (!WEBSITE_URL) return null;
  return (
    <a href={`${WEBSITE_URL}${path}`} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontWeight: 600 }}>
      {children}
    </a>
  );
}

// ---------------------------------------------------------------------------
// Signed out: sign in, create account, forgot password
// ---------------------------------------------------------------------------

function SignInForms() {
  const [mode, setMode] = useState("signIn"); // signIn | signUp | forgot
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isOldEnough, setIsOldEnough] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [needsConfirm, setNeedsConfirm] = useState(false);

  const resendConfirmation = async () => {
    setError("");
    setBusy(true);
    const { error: err } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: `${publicOrigin()}/account` },
    });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else {
      setNeedsConfirm(false);
      setNotice(`We sent a new confirmation link to ${email.trim()}.`);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setNotice("");
    setNeedsConfirm(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const cleanEmail = email.trim();
    if (!cleanEmail) return setError("Enter your email address.");

    if (mode === "signUp") {
      if (password.length < MIN_PASSWORD) return setError(`Use a password with at least ${MIN_PASSWORD} characters.`);
      if (!isOldEnough) return setError("You need to be 13 or older to create an account.");
    }
    if (mode === "signIn" && !password) return setError("Enter your password.");

    setBusy(true);
    try {
      if (mode === "signIn") {
        const { error: err } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (err) {
          setError(friendlyError(err));
          setNeedsConfirm(/email not confirmed/i.test(err.message || ""));
        }
      } else if (mode === "signUp") {
        const { data, error: err } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${publicOrigin()}/account`,
            data: { confirmed_13_or_older: true },
          },
        });
        if (err) setError(friendlyError(err));
        else if (!data.session) {
          setNotice(`Almost done! We sent a link to ${cleanEmail}. Open it to confirm your account, then sign in here.`);
          setMode("signIn");
          setPassword("");
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${publicOrigin()}/account/reset`,
        });
        if (err) setError(friendlyError(err));
        else setNotice(`If there's an account for ${cleanEmail}, we sent a link to reset your password.`);
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const titles = { signIn: "Sign in", signUp: "Create an account", forgot: "Reset your password" };
  const buttonText = { signIn: "Sign in", signUp: "Create account", forgot: "Send reset link" };

  return (
    <div style={card}>
      {mode !== "forgot" && (
        <div role="tablist" aria-label="Sign in or create an account" className="segments" style={{ maxWidth: "none", marginBottom: 18 }}>
          {["signIn", "signUp"].map((m) => <button key={m} role="tab" aria-selected={mode === m} onClick={() => switchMode(m)}>{titles[m]}</button>)}
        </div>
      )}

      <form onSubmit={submit} noValidate>
        {mode === "forgot" && (
          <h2 style={{ fontFamily: SERIF, fontSize: 18, color: COLORS.dark, margin: "0 0 12px" }}>{titles.forgot}</h2>
        )}
        <Message kind="error">{error}</Message>
        <Message kind="notice">{notice}</Message>
        {needsConfirm && (
          <button type="button" onClick={resendConfirmation} disabled={busy} style={{ ...linkButton, display: "block", margin: "0 auto 10px" }}>
            Send the confirmation email again
          </button>
        )}

        <label htmlFor="account-email" style={labelStyle}>
          Email
        </label>
        <input
          id="account-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />

        {mode !== "forgot" && (
          <>
            <label htmlFor="account-password" style={labelStyle}>
              Password{mode === "signUp" ? ` (at least ${MIN_PASSWORD} characters)` : ""}
            </label>
            <input
              id="account-password"
              type="password"
              autoComplete={mode === "signUp" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />
          </>
        )}

        {mode === "signUp" && (
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontFamily: SANS, fontSize: 13.5, color: COLORS.body, lineHeight: 1.5, marginBottom: 14 }}>
            <input
              type="checkbox"
              checked={isOldEnough}
              onChange={(e) => setIsOldEnough(e.target.checked)}
              style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }}
            />
            <span>
              I'm 13 or older
              {WEBSITE_URL && (
                <>
                  {" "}and I agree to the <LegalLink path="/terms">Terms</LegalLink> and{" "}
                  <LegalLink path="/privacy">Privacy Policy</LegalLink>
                </>
              )}
              .
            </span>
          </label>
        )}

        <button type="submit" disabled={busy} style={{ ...primaryButton, width: "100%", opacity: busy ? 0.6 : 1 }}>
          {busy ? "Please wait…" : buttonText[mode]}
        </button>
      </form>

      <div style={{ marginTop: 12, textAlign: "center" }}>
        {mode === "forgot" ? (
          <button onClick={() => switchMode("signIn")} style={linkButton}>
            Back to sign in
          </button>
        ) : (
          <button onClick={() => switchMode("forgot")} style={linkButton}>
            Forgot your password?
          </button>
        )}
      </div>
    </div>
  );
}

const linkButton = {
  background: "none",
  border: "none",
  padding: 6,
  minHeight: 44,
  cursor: "pointer",
  fontFamily: SANS,
  fontSize: 13.5,
  fontWeight: 600,
  color: COLORS.teal,
};

// ---------------------------------------------------------------------------
// After opening a password-reset link
// ---------------------------------------------------------------------------

function NewPasswordForm({ onDone }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Use a password with at least ${MIN_PASSWORD} characters.`);
    if (password !== again) return setError("The two passwords don't match.");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else onDone();
  };

  return (
    <form onSubmit={submit} style={card} noValidate>
      <h2 style={{ fontFamily: SERIF, fontSize: 18, color: COLORS.dark, margin: "0 0 12px" }}>Choose a new password</h2>
      <Message kind="error">{error}</Message>
      <label htmlFor="new-password" style={labelStyle}>
        New password (at least {MIN_PASSWORD} characters)
      </label>
      <input
        id="new-password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        style={inputStyle}
      />
      <label htmlFor="new-password-again" style={labelStyle}>
        Type it again
      </label>
      <input
        id="new-password-again"
        type="password"
        autoComplete="new-password"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        style={inputStyle}
      />
      <button type="submit" disabled={busy} style={{ ...primaryButton, width: "100%", opacity: busy ? 0.6 : 1 }}>
        {busy ? "Saving…" : "Save new password"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Change password while signed in
// ---------------------------------------------------------------------------

function ChangePasswordForm({ email, onDone, onCancel }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!current) return setError("Enter your current password.");
    if (password.length < MIN_PASSWORD) return setError(`Use a new password with at least ${MIN_PASSWORD} characters.`);
    if (password !== again) return setError("The two new passwords don't match.");
    if (password === current) return setError("Choose a password that's different from your current one.");
    setBusy(true);
    try {
      // Check the current password first, so someone at an unlocked phone can't change it.
      const { error: checkErr } = await supabase.auth.signInWithPassword({ email, password: current });
      if (checkErr) {
        setError(/invalid login credentials/i.test(checkErr.message || "") ? "Your current password isn't right." : friendlyError(checkErr));
        return;
      }
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) setError(friendlyError(err));
      else onDone();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (id, label, value, setValue, autoComplete) => (
    <>
      <label htmlFor={id} style={labelStyle}>{label}</label>
      <input id={id} type="password" autoComplete={autoComplete} value={value} onChange={(e) => setValue(e.target.value)} style={inputStyle} />
    </>
  );

  return (
    <form onSubmit={submit} noValidate style={{ marginBottom: 12, padding: 14, borderRadius: 10, border: `1px solid ${COLORS.border}` }}>
      <h2 style={{ fontFamily: SERIF, fontSize: 16, color: COLORS.dark, margin: "0 0 10px" }}>Change your password</h2>
      <Message kind="error">{error}</Message>
      {field("current-password", "Current password", current, setCurrent, "current-password")}
      {field("changed-password", `New password (at least ${MIN_PASSWORD} characters)`, password, setPassword, "new-password")}
      {field("changed-password-again", "Type the new password again", again, setAgain, "new-password")}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={onCancel} disabled={busy} style={{ ...secondaryButton, flex: 1 }}>
          Cancel
        </button>
        <button type="submit" disabled={busy} style={{ ...primaryButton, flex: 1, opacity: busy ? 0.6 : 1 }}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Signed in
// ---------------------------------------------------------------------------

// True when this account is in the team_members table. The review screen is web only,
// so the app on phones never shows the link.
function useIsTeam(user) {
  const [isTeam, setIsTeam] = useState(false);
  useEffect(() => {
    setIsTeam(false);
    if (!supabase || !user || isNativeApp()) return undefined;
    let live = true;
    supabase.from("team_members").select("user_id").eq("user_id", user.id).maybeSingle()
      .then(({ data }) => { if (live) setIsTeam(Boolean(data)); })
      .catch(() => {});
    return () => { live = false; };
  }, [user]);
  return isTeam;
}

function SignedIn({ user, savedCount, onAccountDeleted, onOpenReview }) {
  const isTeam = useIsTeam(user);
  const [confirming, setConfirming] = useState(false);
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signOut = async () => {
    setError("");
    const { error: err } = await supabase.auth.signOut();
    if (err) setError(friendlyError(err));
  };

  const deleteAccount = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session && data.session.access_token;
      if (!token) throw new Error("Please sign in again, then try deleting your account.");
      const response = await fetch(`${publicOrigin()}/api/delete-account`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Couldn't delete your account. Please try again.");
      await supabase.auth.signOut({ scope: "local" });
      onAccountDeleted();
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };

  return (
    <div style={card}>
      <SectionLabel>Signed in as</SectionLabel>
      <p style={{ fontFamily: SANS, fontSize: 15, fontWeight: 600, color: COLORS.dark, margin: "0 0 4px", wordBreak: "break-all" }}>
        {user.email}
      </p>
      <p style={{ fontFamily: SANS, fontSize: 13.5, color: COLORS.muted, margin: "0 0 16px" }}>
        {savedCount === 1 ? "1 saved claim" : `${savedCount} saved claims`} in your account
      </p>
      {isTeam && onOpenReview && (
        <button onClick={onOpenReview} style={{ ...primaryButton, width: "100%", marginBottom: 10 }}>
          <ClipboardCheck size={15} aria-hidden="true" /> Team review: drafts, add claims, accuracy test
        </button>
      )}
      <Message kind="error">{error}</Message>
      <Message kind="notice">{notice}</Message>
      {changing ? (
        <ChangePasswordForm
          email={user.email}
          onCancel={() => setChanging(false)}
          onDone={() => {
            setChanging(false);
            setNotice("Your new password is saved.");
          }}
        />
      ) : (
        <button
          onClick={() => {
            setNotice("");
            setChanging(true);
          }}
          style={{ ...secondaryButton, width: "100%", marginBottom: 10 }}
        >
          <KeyRound size={15} aria-hidden="true" /> Change password
        </button>
      )}
      <button onClick={signOut} style={{ ...secondaryButton, width: "100%", marginBottom: 10 }}>
        <LogOut size={15} aria-hidden="true" /> Sign out
      </button>

      {!confirming ? (
        <button onClick={() => setConfirming(true)} style={{ ...linkButton, color: COLORS.rust, width: "100%" }}>
          Delete my account
        </button>
      ) : (
        <div role="alertdialog" aria-labelledby="delete-title" aria-describedby="delete-text" style={{ marginTop: 8, padding: 14, borderRadius: 10, background: COLORS.warnBg, border: `1px solid ${COLORS.warnLine}` }}>
          <h2 id="delete-title" style={{ fontFamily: SERIF, fontSize: 16, color: COLORS.dark, margin: "0 0 6px" }}>
            Delete your account?
          </h2>
          <p id="delete-text" style={{ fontFamily: SANS, fontSize: 13.5, lineHeight: 1.5, color: COLORS.body, margin: "0 0 12px" }}>
            This permanently deletes your account, your email address and your saved claims. It can't be undone.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setConfirming(false)} disabled={busy} style={{ ...secondaryButton, flex: 1 }}>
              Cancel
            </button>
            <button
              onClick={deleteAccount}
              disabled={busy}
              style={{ ...primaryButton, flex: 1, background: COLORS.rust, opacity: busy ? 0.6 : 1 }}
            >
              <Trash2 size={15} aria-hidden="true" /> {busy ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// About links (always shown)
// ---------------------------------------------------------------------------

function InterestsRow() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(readInterests);
  return (
    <>
      <div className="card row-list">
        <button onClick={() => setOpen(true)}>
          <span>Your interests<span className="meta" style={{ display: "block" }}>{picked.length ? INTERESTS.filter((i) => picked.includes(i.id)).map((i) => i.label).join(", ") : "A bit of everything"}</span></span>
          <ChevronRight size={16} color={COLORS.muted} aria-hidden="true" />
        </button>
      </div>
      {open && <InterestSheet onClose={() => setOpen(false)} onSaved={(ids) => { setPicked(ids); resetFeed(); }} />}
    </>
  );
}

function AboutLinks({ onOpenHowWeRate, onOpenVolunteer, onOpenNew }) {
  const external = [
    ["/privacy", "Privacy policy"],
    ["/terms", "Terms of use"],
    ["/support", "Help and contact"],
  ];
  return (
    <div>
      <h2 className="section-heading" style={{ marginTop: 28 }}>About MedCheck</h2>
      <div className="card row-list">
        <button onClick={onOpenHowWeRate}>How we rate evidence <ChevronRight size={16} color={COLORS.muted} aria-hidden="true" /></button>
        <button onClick={onOpenNew}>What's new in the evidence <ChevronRight size={16} color={COLORS.muted} aria-hidden="true" /></button>
        {onOpenVolunteer && <button onClick={onOpenVolunteer}>Volunteer: research claims <ChevronRight size={16} color={COLORS.muted} aria-hidden="true" /></button>}
        {WEBSITE_URL &&
          external.map(([path, label]) => (
            <a key={path} href={`${WEBSITE_URL}${path}`} target="_blank" rel="noreferrer">
              <span>{label}<span className="sr-only"> (opens in a new window)</span></span>
              <ExternalLink size={15} color={COLORS.muted} aria-hidden="true" />
            </a>
          ))}
      </div>
      <Disclaimer />
    </div>
  );
}

// ---------------------------------------------------------------------------

function DarkModeSwitch() {
  const [on, setOn] = useState(isDarkMode);
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => { setDarkMode(!on); setOn(!on); }}
      style={{
        ...card, marginTop: 16, width: "100%", minHeight: 60, display: "flex", alignItems: "center", gap: 10,
        cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: COLORS.dark, textAlign: "left",
      }}
    >
      <Moon size={18} aria-hidden="true" />
      <span style={{ flex: 1 }}>Dark mode</span>
      <span aria-hidden="true" style={{ fontSize: 13, fontWeight: 600, color: COLORS.muted }}>{on ? "On" : "Off"}</span>
      <span aria-hidden="true" className="switch" />
    </button>
  );
}

function TextSizePicker() {
  const [size, setSize] = useState(getTextSize);
  return (
    <fieldset style={{ ...card, margin: "16px 0" }}>
      <legend style={{ float: "left", width: "100%", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: COLORS.dark, padding: 0, marginBottom: 12 }}>Text size</legend>
      <div style={{ clear: "both", display: "flex", gap: 8, flexWrap: "wrap" }}>
        {TEXT_SIZES.map((s) => (
          <label
            key={s.id}
            style={{
              display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 14px",
              borderRadius: 10, cursor: "pointer", fontFamily: SANS, fontSize: 14 * s.scale, color: COLORS.dark,
              border: `1.5px solid ${size === s.id ? COLORS.teal : COLORS.border}`,
              background: size === s.id ? COLORS.selected : COLORS.white,
            }}
          >
            <input
              type="radio" name="text-size" value={s.id} checked={size === s.id}
              onChange={() => { setTextSize(s.id); setSize(s.id); }}
              style={{ width: 18, height: 18, accentColor: COLORS.teal, margin: 0 }}
            />
            {s.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// The voice for Listen. Only the voices on this device or browser; all free, nothing leaves the device.
function VoicePicker() {
  const [voices, setVoices] = useState([]);
  const [choice, setChoice] = useState(getVoiceChoice);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!canSpeak()) return undefined;
    let live = true;
    const load = () => loadVoices().then((v) => { if (live) setVoices(rankVoices(v, "en-US").slice(0, 15)); });
    load();
    window.speechSynthesis.addEventListener?.("voiceschanged", load);
    return () => { live = false; window.speechSynthesis.removeEventListener?.("voiceschanged", load); stopSpeaking(); };
  }, []);
  if (!canSpeak() || voices.length === 0) return null;
  const auto = pickVoice(voices, "en-US");
  const pick = (name) => { setChoice(name); setVoiceChoice(name); setNote(""); };
  const tryIt = () => {
    setNote("");
    speak("This is how MedCheck will read claims to you.", { voiceName: choice, onError: setNote });
  };
  return (
    <div style={{ ...card, marginTop: 16 }}>
      <label htmlFor="voice-choice" style={{ ...labelStyle, fontSize: 14, fontWeight: 700 }}>Voice for Listen</label>
      <select id="voice-choice" value={choice} onChange={(e) => pick(e.target.value)} style={{ ...inputStyle, marginBottom: 10 }}>
        <option value="">Automatic{auto ? ` (${auto.name})` : ""}</option>
        {voices.map((v) => <option key={v.name} value={v.name}>{v.name}{v.localService ? "" : " (needs internet)"}</option>)}
      </select>
      <button onClick={tryIt} style={{ ...secondaryButton, width: "100%" }}>Try this voice</button>
      <Message kind="error">{note}</Message>
      <p style={{ fontFamily: SANS, fontSize: 12.5, color: COLORS.muted, margin: "8px 0 0" }}>
        These are the voices built into this device or browser. On a Mac or iPhone, nicer voices can be added for free in Settings, under Accessibility, then Spoken Content, then Voices.
      </p>
    </div>
  );
}

export default function AccountScreen({ auth, savedCount, onOpenHowWeRate, onOpenVolunteer, onOpenReview, onOpenNew }) {
  const [deleted, setDeleted] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const { user, ready, recovering, finishRecovery } = auth;

  let body;
  if (!accountsEnabled) {
    body = (
      <div style={card}>
        <p style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.6, color: COLORS.body, margin: 0 }}>
          Accounts are coming soon. For now, your saved claims are kept on this device.
        </p>
      </div>
    );
  } else if (!ready) {
    body = <div style={{ marginBottom: 16 }}><Skeleton rows={2} label="Loading your account" /></div>;
  } else if (recovering && user) {
    body = (
      <NewPasswordForm
        onDone={() => {
          setPasswordChanged(true);
          finishRecovery();
        }}
      />
    );
  } else if (user) {
    body = (
      <>
        <Message kind="notice">{passwordChanged ? "Your new password is saved." : ""}</Message>
        <SignedIn user={user} savedCount={savedCount} onAccountDeleted={() => setDeleted(true)} onOpenReview={onOpenReview} />
      </>
    );
  } else {
    body = (
      <>
        <Message kind="notice">{deleted ? "Your account and saved claims were deleted." : ""}</Message>
        <SignInForms />
      </>
    );
  }

  return (
    <div className="page" style={{ "--column": "560px" }}>
      <ScreenTitle
        title="Account"
        subtitle={accountsEnabled ? "An account keeps your saved claims on all your devices. It's optional." : undefined}
      />
      {body}
      <InterestsRow />
      <DarkModeSwitch />
      <TextSizePicker />
      <VoicePicker />
      <AboutLinks onOpenHowWeRate={onOpenHowWeRate} onOpenVolunteer={onOpenVolunteer} onOpenNew={onOpenNew} />
    </div>
  );
}
