// Maps each screen to a web address, so screens and claims have links people can share.
//
//   /                  Feed, the home page: topics and claims (/discover opens it too)
//   /check             Fact Check, with ?q=... to start a search
//   /add               Add a claim: send one to the team with a rating and sources
//   /ask               Ask Sage (the chat)
//   /quiz              Quiz
//   /saved             Saved claims, history and progress (/library opens it too)
//   /radar             What's new in the evidence, linked from the Feed
//   /account           Sign in, account, about
//   /account/reset     Where password-reset emails land
//   /how-we-rate       How we rate evidence
//   /claim/<id>        The evidence page for one claim, e.g. /claim/vitamin-c-colds
//   /review            Team review screen (web only, team members only)
//   /volunteer         Volunteers submit claims for review
import { publicOrigin } from "./config.js";

const SCREEN_PATHS = {
  feed: "/",
  check: "/check",
  add: "/add",
  ask: "/ask",
  quiz: "/quiz",
  saved: "/saved",
  radar: "/radar",
  account: "/account",
  howWeRate: "/how-we-rate",
  review: "/review",
  volunteer: "/volunteer",
};

// Addresses these pages had for a while, so links and bookmarks from then still open.
const OLD_PATHS = { "/discover": "feed", "/library": "saved" };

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
  return { screen: screen || "feed", claimId: null };
}

// The full link to a claim. Inside the phone apps this is the public web address,
// so a shared link opens for anyone.
export function claimUrl(claimId) {
  return `${publicOrigin()}${pathFor("claim", claimId)}`;
}
