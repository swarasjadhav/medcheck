// Links that open a screen in the app: from the home screen widget (medcheck://...) or the web.
//   medcheck://check?q=coffee     Fact Check, with "coffee" already searched
//   medcheck://check              Fact Check, ready to type
//   medcheck://claim/<id>         One claim (the widget's claim of the day)
//   https://<site>/check?q=coffee The same on the web
const ID = /^[a-z0-9-]{1,80}$/;

/** Returns { screen, claimId, query } for a link the app understands, or null. */
export function parseAppLink(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  let path;
  if (url.protocol === "medcheck:") {
    // medcheck://check?q=x parses with "check" as the host.
    path = `/${url.host}${url.pathname}`.replace(/\/+$/, "");
  } else if (url.protocol === "https:") {
    path = url.pathname.replace(/\/+$/, "");
  } else {
    return null;
  }
  const query = (url.searchParams.get("q") || "").trim().slice(0, 200);
  if (path === "/check") return { screen: "check", claimId: null, query };
  if (path === "/ask") return { screen: "ask", claimId: null, query: "" };
  const claim = path.match(/^\/claim\/([^/]+)$/i);
  if (claim && ID.test(claim[1].toLowerCase())) return { screen: "claim", claimId: claim[1].toLowerCase(), query: "" };
  if (path === "" || path === "/") return { screen: "feed", claimId: null, query: "" };
  return null;
}
