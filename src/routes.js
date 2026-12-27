// Maps each screen to a web address, so screens and claims have links people can share.
//
//   /                  Feed
//   /check             Fact Check
//   /ask               Ask MedCheck (the chat)
//   /quiz              Quiz
//   /saved             Saved claims
//   /account           Sign in, account, about
//   /account/reset     Where password-reset emails land
//   /how-we-rate       How we rate evidence
//   /claim/<id>        The evidence page for one claim, e.g. /claim/vitamin-c-colds
//   /review            Team review screen (web only, team members only)
//   /volunteer         Volunteers submit claims for review
//   anything else      "We couldn't find that page"
// A new address also has to be added to "rewrites" in vercel.json (tests/routes.test.ts checks this).
import { publicOrigin } from "./config.js";

const SCREEN_PATHS = {
  feed: "/",
  check: "/check",
  ask: "/ask",
  quiz: "/quiz",
  saved: "/saved",
  account: "/account",
  howWeRate: "/how-we-rate",
  review: "/review",
  volunteer: "/volunteer",
};

export const ALL_PATHS = Object.values(SCREEN_PATHS);

export function pathFor(screen, claimId) {
  if (screen === "claim" && claimId) return `/claim/${claimId}`;
  return SCREEN_PATHS[screen] || "/";
}

export function parsePath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const claim = clean.match(/^\/claim\/([a-z0-9-]+)$/i);
  if (claim) return { screen: "claim", claimId: claim[1].toLowerCase() };
  if (clean === "/account/reset") return { screen: "account", claimId: null };
  const screen = Object.keys(SCREEN_PATHS).find((s) => SCREEN_PATHS[s] === clean);
  return { screen: screen || "notFound", claimId: null };
}

// The full link to a claim. Inside the phone apps this is the public web address,
// so a shared link opens for anyone.
export function claimUrl(claimId) {
  return `${publicOrigin()}${pathFor("claim", claimId)}`;
}
