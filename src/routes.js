// Maps each screen to a web address, so screens and claims have links people can share.
//
//   /                  Check, the home page (/check opens it too)
//   /discover          Discover: swipe through claims
//   /radar             Radar: new research and changing evidence
//   /library           Library: saved claims, history and learning (/saved opens it too)
//   /quiz              Quiz, reached from the Library
//   /ask               Ask MedCheck (the chat), linked from Check when AI is on
//   /account           Sign in, account, about
//   /account/reset     Where password-reset emails land
//   /how-we-rate       How we rate evidence
//   /claim/<id>        The evidence page for one claim, e.g. /claim/vitamin-c-colds
//   /review            Team review screen (web only, team members only)
//   /volunteer         Volunteers submit claims for review
import { publicOrigin } from "./config.js";

const SCREEN_PATHS = {
  check: "/",
  discover: "/discover",
  radar: "/radar",
  library: "/library",
  ask: "/ask",
  quiz: "/quiz",
  account: "/account",
  howWeRate: "/how-we-rate",
  review: "/review",
  volunteer: "/volunteer",
};

// Addresses from before the four pages. Shared links, bookmarks and the phone widget still use them.
const OLD_PATHS = { "/check": "check", "/saved": "library" };

export function pathFor(screen, claimId) {
  if (screen === "claim" && claimId) return `/claim/${claimId}`;
  return SCREEN_PATHS[screen] || "/";
}

export function parsePath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const claim = clean.match(/^\/claim\/([a-z0-9-]+)$/i);
  if (claim) return { screen: "claim", claimId: claim[1].toLowerCase() };
  if (clean === "/account/reset") return { screen: "account", claimId: null };
  const screen = OLD_PATHS[clean] || Object.keys(SCREEN_PATHS).find((s) => SCREEN_PATHS[s] === clean);
  return { screen: screen || "check", claimId: null };
}

// The full link to a claim. Inside the phone apps this is the public web address,
// so a shared link opens for anyone.
export function claimUrl(claimId) {
  return `${publicOrigin()}${pathFor("claim", claimId)}`;
}
