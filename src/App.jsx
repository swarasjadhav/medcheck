// The app shell: header, screens, navigation, and moving between screens.
// Each screen lives in src/screens/. Shared UI is in src/ui.jsx.
import React, { useEffect, useRef, useState } from "react";
import { Bookmark, FileSearch, HelpCircle, Home, MessageCircle, User } from "lucide-react";
import { cachedClaims, loadClaims } from "./lib/claims.js";
import { ReadyNotes } from "./WaitingClaims.jsx";
import { readWaiting } from "./lib/waiting-claims.js";
import { pathFor, parsePath } from "./routes.js";
import { parseAppLink } from "./lib/deep-link.js";
import { isNativeApp } from "./config.js";
import { useAuth } from "./lib/useAuth.js";
import { useSavedClaims } from "./lib/useSavedClaims.js";
import { Logo } from "./ui.jsx";
import FactCheckScreen from "./screens/FactCheckScreen.jsx";
import AddClaimScreen from "./screens/AddClaimScreen.jsx";
import { startForm } from "./lib/add-claim.js";
import FeedScreen, { resetFeed, showInFeed } from "./screens/FeedScreen.jsx";
import RadarScreen from "./screens/RadarScreen.jsx";
import SavedScreen from "./screens/SavedScreen.jsx";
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
  { id: "feed", label: "Feed", Icon: Home },
  { id: "check", label: "Fact Check", Icon: FileSearch },
  { id: "ask", label: "Ask", Icon: MessageCircle },
  { id: "quiz", label: "Myth or Fact", Icon: HelpCircle },
  { id: "saved", label: "Saved", Icon: Bookmark },
];
// Screens without their own tab light up the one they're reached from.
const PARENT_TAB = { radar: "feed", add: "check" };

const PAGE_TITLES = {
  feed: "MedCheck: what the evidence says about health claims",
  check: "Fact check a health claim · MedCheck",
  add: "Add a claim · MedCheck",
  ask: "Ask Sage · MedCheck",
  quiz: "Myth or Fact · MedCheck",
  saved: "Saved · MedCheck",
  radar: "What's new in the evidence · MedCheck",
  account: "Account · MedCheck",
  howWeRate: "How we rate evidence · MedCheck",
  review: "Team review · MedCheck",
  volunteer: "Volunteer · MedCheck",
};

function TopNav({ active, onChange }) {
  return (
    <nav aria-label="Main" className="top-nav">
      {TABS.map(({ id, label, Icon }) => (
        <button key={id} onClick={() => onChange(id)} aria-current={active === id ? "page" : undefined}>
          <Icon size={17} strokeWidth={2} aria-hidden="true" />{label}
        </button>
      ))}
    </nav>
  );
}

function TabBar({ active, onChange }) {
  return (
    <nav aria-label="Main" className="tab-bar">
      {TABS.map(({ id, label, Icon }) => (
        <button key={id} onClick={() => onChange(id)} aria-current={active === id ? "page" : undefined}>
          <span className="tab-icon"><Icon size={20} strokeWidth={active === id ? 2.3 : 1.9} aria-hidden="true" /></span>
          {label}
        </button>
      ))}
    </nav>
  );
}

export default function App() {
  // The web address decides the first screen, so a shared link
  // like /claim/vitamin-c-colds opens straight to that claim.
  const [route, setRoute] = useState(() => parsePath(window.location.pathname));
  const [returnScreen, setReturnScreen] = useState("feed");
  // What's in the Fact Check page's search box. It lives here so it's still there after reading a claim.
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

  // Tapping a tab while already on it starts it over: an empty search, or back to the top.
  const openTab = (id) => {
    if (id === screen) {
      if (id === "check") { setQuery(""); setBrowse(null); }
      if (id === "feed") resetFeed();
      document.querySelector("#main .page")?.scrollTo({ top: 0, behavior: "smooth" });
    }
    go(id);
  };
  const search = (text) => { setQuery(text); setAsked(text.trim()); };
  // The topic open on Fact Check: { id, level }, or null. The Feed's search button opens the topics.
  const [browse, setBrowse] = useState(null);
  const openSearch = () => { setQuery(""); setBrowse(null); go("check"); };
  const swipeTopic = () => { showInFeed({ category: browse.id === "all" ? null : browse.id, level: browse.level }); go("feed"); };
  const searchFor = (text) => { search(text); go("check"); };

  const openTopic = (topic) => go("claim", topic.id);
  // "Add a claim", with the words already typed in Fact Check when there are any.
  const addClaim = (text = "") => { startForm(text); go("add"); };
  // Signing in from that form, or from a search, brings the person back with what they typed still there.
  const backTo = useRef(null);
  const signInFrom = (from) => { backTo.current = from; go("account"); };
  useEffect(() => { if (screen !== "account" && screen !== backTo.current) backTo.current = null; }, [screen]);
  useEffect(() => {
    if (auth.user && screen === "account" && backTo.current) { const to = backTo.current; backTo.current = null; go(to); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user]);
  // After the AI adds a claim, reload the list so it shows up in the Feed, search and the chat.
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
      go(screen === "claim" || screen === "howWeRate" ? returnScreen : "feed");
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

  // Your progress (in Saved): count each claim opened.
  useEffect(() => {
    if (activeTopic) recordActivity("read", { claimId: activeTopic.id });
  }, [activeTopic?.id]);

  // Browser tab title.
  useEffect(() => {
    document.title = activeTopic
      ? `${activeTopic.claim}: what the evidence says · MedCheck`
      : PAGE_TITLES[screen] || PAGE_TITLES.feed;
  }, [screen, activeTopic]);

  const from = screen === "claim" ? returnScreen : screen;
  const activeTab = TABS.some((t) => t.id === from) ? from : PARENT_TAB[from] || null;

  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="app-header">
        <button onClick={() => openTab("feed")} aria-label="MedCheck home" className="brand">
          <Logo size={28} />
          MedCheck
        </button>
        <TopNav active={activeTab} onChange={openTab} />
        <button
          onClick={() => go("account")}
          aria-label={auth.user ? "Your account" : "Account and sign in"}
          aria-current={screen === "account" ? "page" : undefined}
          className={`account-button${auth.user ? " signed-in" : ""}`}
        >
          <User size={19} aria-hidden="true" />
        </button>
      </header>

      <main id="main" tabIndex={-1} className="app-main">
        {screen !== "claim" && screen !== "review" && <ReadyNotes topics={TOPICS} onOpenTopic={openTopic} />}
        {screen === "check" && <FactCheckScreen isSaved={saves.isSaved} onToggleSave={saves.toggle} query={query} onQuery={setQuery} asked={asked} onSearch={search} onAsk={() => go("ask")} topics={TOPICS} onOpenTopic={openTopic} user={auth.user} onGoToAccount={() => signInFrom("check")} onClaimsAdded={reloadClaims} onAddClaim={addClaim} onOpenNew={() => go("radar")} browse={browse} onBrowse={setBrowse} onSwipe={swipeTopic} />}
        {screen === "add" && <AddClaimScreen topics={TOPICS} user={auth.user} onBack={goBack} onOpenTopic={openTopic} onGoToAccount={() => signInFrom("add")} />}
        {screen === "feed" && <FeedScreen topics={TOPICS} onOpenTopic={openTopic} onBrowse={openSearch} isSaved={saves.isSaved} onToggleSave={saves.toggle} onAddClaim={() => addClaim()} />}
        {screen === "radar" && <RadarScreen topics={TOPICS} onOpenTopic={openTopic} isSaved={saves.isSaved} onBack={goBack} />}
        {screen === "ask" && <ChatScreen topics={TOPICS} onOpenTopic={openTopic} user={auth.user} onGoToAccount={() => go("account")} onClaimsAdded={reloadClaims} />}
        {screen === "quiz" && <QuizScreen topics={TOPICS} onOpenTopic={openTopic} />}
        {screen === "saved" && (
          <SavedScreen
            onSearch={searchFor}
            onBrowse={() => go("feed")}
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
          <AccountScreen auth={auth} savedCount={saves.savedIds.length} onOpenHowWeRate={() => go("howWeRate")} onOpenVolunteer={() => go("volunteer")} onOpenReview={() => go("review")} onOpenNew={() => go("radar")} />
        )}
        {screen === "volunteer" && <VolunteerScreen onBack={goBack} user={auth.user} onGoToAccount={() => go("account")} />}
        {screen === "howWeRate" && <HowWeRateScreen onBack={goBack} />}
        {screen === "review" && <ReviewScreen onBack={goBack} onAddClaim={addClaim} user={auth.user} onPublished={() => loadClaims().then(({ topics }) => setTopics(topics))} />}
        {screen === "claim" && (
          <ClaimScreen
            topic={activeTopic}
            onBack={activeTopic ? goBack : () => go("feed")}
            saved={activeTopic ? saves.isSaved(activeTopic.id) : false}
            onToggleSave={saves.toggle}
            onOpenHowWeRate={() => go("howWeRate")}
            topics={TOPICS}
            onOpenTopic={openTopic}
          />
        )}
      </main>

      <TabBar active={activeTab} onChange={openTab} />
      {welcome && <Welcome onDone={() => { setWelcome(false); resetFeed(); }} onAsk={() => { setWelcome(false); go("ask"); }} />}
    </div>
  );
}
