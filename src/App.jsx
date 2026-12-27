// The app shell: header, screens, navigation, and moving between screens.
// Each screen lives in src/screens/. Shared UI is in src/ui.jsx.
import React, { useEffect, useRef, useState } from "react";
import { Activity, GalleryVerticalEnd, LibraryBig, Search, User } from "lucide-react";
import { cachedClaims, loadClaims } from "./lib/claims.js";
import { ReadyNotes } from "./WaitingClaims.jsx";
import { readWaiting } from "./lib/waiting-claims.js";
import { pathFor, parsePath } from "./routes.js";
import { parseAppLink } from "./lib/deep-link.js";
import { isNativeApp } from "./config.js";
import { useAuth } from "./lib/useAuth.js";
import { useSavedClaims } from "./lib/useSavedClaims.js";
import { COLORS, SANS, Logo } from "./ui.jsx";
import FactCheckScreen from "./screens/FactCheckScreen.jsx";
import DiscoverScreen from "./screens/DiscoverScreen.jsx";
import RadarScreen from "./screens/RadarScreen.jsx";
import LibraryScreen from "./screens/LibraryScreen.jsx";
import VolunteerScreen from "./screens/VolunteerScreen.jsx";
import ClaimScreen from "./screens/ClaimScreen.jsx";
import QuizScreen from "./screens/QuizScreen.jsx";
import AccountScreen from "./screens/AccountScreen.jsx";
import HowWeRateScreen from "./screens/HowWeRateScreen.jsx";
import ReviewScreen from "./screens/ReviewScreen.jsx";
import ChatScreen from "./screens/ChatScreen.jsx";
import Welcome, { shouldShowWelcome } from "./Welcome.jsx";
import { recordActivity } from "./lib/activity.js";
import { clearSearches } from "./lib/recent-searches.js";

const TABS = [
  { id: "check", label: "Check", Icon: Search },
  { id: "discover", label: "Discover", Icon: GalleryVerticalEnd },
  { id: "radar", label: "Radar", Icon: Activity },
  { id: "library", label: "Library", Icon: LibraryBig },
];
// Screens without their own tab light up the one they're reached from.
const PARENT_TAB = { ask: "check", quiz: "library" };

const PAGE_TITLES = {
  check: "MedCheck: what the evidence says about health claims",
  discover: "Discover · MedCheck",
  radar: "Radar: new and changing evidence · MedCheck",
  library: "Library · MedCheck",
  ask: "Ask Sage · MedCheck",
  quiz: "Quiz · MedCheck",
  account: "Account · MedCheck",
  howWeRate: "How we rate evidence · MedCheck",
  review: "Team review · MedCheck",
};

function TopNav({ active, onChange }) {
  return (
    <nav aria-label="Main" className="top-nav">
      {TABS.map(({ id, label }) => (
        <button key={id} onClick={() => onChange(id)} aria-current={active === id ? "page" : undefined}>{label}</button>
      ))}
    </nav>
  );
}

function TabBar({ active, onChange }) {
  return (
    <nav aria-label="Main" className="tab-bar">
      {TABS.map(({ id, label, Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            aria-current={isActive ? "page" : undefined}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              padding: "10px 0 12px",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: isActive ? COLORS.primary : COLORS.muted,
            }}
          >
            <Icon size={19} strokeWidth={isActive ? 2.4 : 1.8} aria-hidden="true" />
            <span style={{ fontFamily: SANS, fontSize: 11, fontWeight: isActive ? 700 : 500 }}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default function App() {
  // The web address decides the first screen, so a shared link
  // like /claim/vitamin-c-colds opens straight to that claim.
  const [route, setRoute] = useState(() => parsePath(window.location.pathname));
  const [returnScreen, setReturnScreen] = useState("check");
  // What's in the Check page's search box. It lives here so it's still there after reading a claim.
  // /check?q=... on the web and the phone widget can fill it in.
  const [query, setQuery] = useState(() =>
    parsePath(window.location.pathname).screen === "check" ? (new URLSearchParams(window.location.search).get("q") || "").slice(0, 200) : "");

  // Claims: start with the copy on this device (or the built-in 20), then load the latest.
  const [TOPICS, setTopics] = useState(cachedClaims);
  useEffect(() => {
    let alive = true;
    loadClaims().then(({ topics }) => alive && setTopics(topics));
    return () => {
      alive = false;
    };
  }, []);

  // The words the person asked to have looked up. Typing alone never sends anything to the server.
  const [asked, setAsked] = useState("");

  const [welcome, setWelcome] = useState(() => !query && shouldShowWelcome(parsePath(window.location.pathname).screen));
  const auth = useAuth();
  const saves = useSavedClaims(auth.user);

  const { screen, claimId } = route;
  const activeTopic = screen === "claim" ? TOPICS.find((t) => t.id === claimId) || null : null;

  // Switch screens and update the address bar to match.
  const go = (nextScreen, nextClaimId = null) => {
    if (screen !== "claim" && screen !== "howWeRate") setReturnScreen(screen);
    setRoute({ screen: nextScreen, claimId: nextClaimId });
    const path = pathFor(nextScreen, nextClaimId);
    if (path !== window.location.pathname) {
      window.history.pushState({ inApp: true }, "", path);
    }
  };

  // Tapping Check (or the logo) while already there starts over with an empty search.
  const openTab = (id) => {
    if (id === "check" && screen === "check") setQuery("");
    go(id);
  };
  const search = (text) => { setQuery(text); setAsked(text.trim()); };
  const searchFor = (text) => { search(text); go("check"); };

  const openTopic = (topic) => go("claim", topic.id);
  // After the AI adds a claim, reload the list so it shows up in Discover, search and the chat.
  const reloadClaims = () => loadClaims().then(({ topics }) => setTopics(topics), () => {});

  // "Tell me when it's ready": while claims are waiting for the team, check the claims list again
  // whenever MedCheck comes back to the screen (at most every 2 minutes) and every 10 minutes.
  useEffect(() => {
    let last = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible" || !readWaiting().length || Date.now() - last < 120_000) return;
      last = Date.now();
      reloadClaims();
    };
    const timer = setInterval(check, 600_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goBack = () => {
    // Opened from inside the app: use the browser's history.
    // Opened from a shared link: there's nothing to go back to, so show where they came from.
    if (window.history.state && window.history.state.inApp) {
      window.history.back();
    } else {
      go(activeTopic || screen === "howWeRate" ? returnScreen : "check");
    }
  };

  // Browser back/forward buttons.
  useEffect(() => {
    const onPopState = () => setRoute(parsePath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // The phone apps: a tap on the home screen widget opens medcheck://check?q=... or medcheck://claim/<id>.
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    let remove = () => {};
    const open = (link) => {
      const to = parseAppLink(link);
      if (!to) return;
      if (to.screen === "check") setQuery(to.query);
      go(to.screen, to.claimId);
    };
    import("@capacitor/app").then(({ App: CapApp }) => {
      CapApp.getLaunchUrl().then((r) => r?.url && open(r.url)).catch(() => {});
      CapApp.addListener("appUrlOpen", ({ url }) => open(url)).then((h) => { remove = () => h.remove(); });
    }).catch(() => {});
    return () => remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A password-reset email link opens the Account screen to choose a new password.
  useEffect(() => {
    if (auth.recovering && screen !== "account") go("account");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.recovering]);

  // Signing out clears this device's searches, like its saved claims (useSavedClaims.js).
  const signedIn = useRef(false);
  useEffect(() => {
    if (signedIn.current && !auth.user) { clearSearches(); setQuery(""); }
    signedIn.current = Boolean(auth.user);
  }, [auth.user]);

  // Your progress (in the Library): count each claim opened.
  useEffect(() => {
    if (activeTopic) recordActivity("read", { claimId: activeTopic.id });
  }, [activeTopic?.id]);

  // Browser tab title.
  useEffect(() => {
    document.title = activeTopic
      ? `${activeTopic.claim}: what the evidence says · MedCheck`
      : PAGE_TITLES[screen] || PAGE_TITLES.check;
  }, [screen, activeTopic]);

  const from = screen === "claim" ? returnScreen : screen;
  const activeTab = TABS.some((t) => t.id === from) ? from : PARENT_TAB[from] || null;

  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="app-header">
        <button
          onClick={() => openTab("check")}
          aria-label="MedCheck home"
          style={{ display: "flex", alignItems: "center", gap: 9, minHeight: 44, background: "none", border: "none", padding: 0, cursor: "pointer" }}
        >
          <Logo size={24} />
          <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 17, letterSpacing: -0.5, color: COLORS.dark }}>
            MedCheck
          </span>
        </button>
        <TopNav active={activeTab} onChange={openTab} />
        <button
          onClick={() => go("account")}
          aria-label={auth.user ? "Your account" : "Account and sign in"}
          aria-current={screen === "account" ? "page" : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 44, // 44 points: Apple's smallest comfortable tap target
            height: 44,
            borderRadius: 999,
            border: `1px solid ${COLORS.border}`,
            background: auth.user ? COLORS.primary : COLORS.white,
            color: auth.user ? COLORS.white : COLORS.dark,
            cursor: "pointer",
          }}
        >
          <User size={17} aria-hidden="true" />
        </button>
      </header>

      <main id="main" tabIndex={-1} className="app-main">
        {screen !== "claim" && screen !== "review" && <ReadyNotes topics={TOPICS} onOpenTopic={openTopic} />}
        {screen === "check" && <FactCheckScreen query={query} onQuery={setQuery} asked={asked} onSearch={search} onAsk={() => go("ask")} topics={TOPICS} onOpenTopic={openTopic} user={auth.user} onGoToAccount={() => go("account")} onClaimsAdded={reloadClaims} />}
        {screen === "discover" && <DiscoverScreen topics={TOPICS} onOpenTopic={openTopic} isSaved={saves.isSaved} onToggleSave={saves.toggle} />}
        {screen === "radar" && <RadarScreen topics={TOPICS} onOpenTopic={openTopic} isSaved={saves.isSaved} />}
        {screen === "ask" && <ChatScreen topics={TOPICS} onOpenTopic={openTopic} user={auth.user} onGoToAccount={() => go("account")} onClaimsAdded={reloadClaims} />}
        {screen === "quiz" && <QuizScreen topics={TOPICS} onOpenTopic={openTopic} />}
        {screen === "library" && (
          <LibraryScreen
            onSearch={searchFor}
            onOpenQuiz={() => go("quiz")}
            topics={TOPICS}
            savedIds={saves.savedIds}
            onOpenTopic={openTopic}
            onToggleSave={saves.toggle}
            user={auth.user}
            syncError={saves.syncError}
            onGoToAccount={() => go("account")}
          />
        )}
        {screen === "account" && (
          <AccountScreen auth={auth} savedCount={saves.savedIds.length} onOpenHowWeRate={() => go("howWeRate")} onOpenVolunteer={() => go("volunteer")} onOpenReview={() => go("review")} />
        )}
        {screen === "volunteer" && <VolunteerScreen user={auth.user} onGoToAccount={() => go("account")} />}
        {screen === "howWeRate" && <HowWeRateScreen onBack={goBack} />}
        {screen === "review" && <ReviewScreen user={auth.user} onPublished={() => loadClaims().then(({ topics }) => setTopics(topics))} />}
        {screen === "claim" && (
          <ClaimScreen
            topic={activeTopic}
            onBack={activeTopic ? goBack : () => go("check")}
            saved={activeTopic ? saves.isSaved(activeTopic.id) : false}
            onToggleSave={saves.toggle}
            onOpenHowWeRate={() => go("howWeRate")}
            topics={TOPICS}
            onOpenTopic={openTopic}
          />
        )}
      </main>

      <TabBar active={activeTab} onChange={openTab} />
      {welcome && <Welcome onDone={() => setWelcome(false)} />}
    </div>
  );
}
