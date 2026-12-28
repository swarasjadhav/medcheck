// Review > Totals: how MedCheck is doing, as totals for the whole app. Nothing here is about one person
// (api/_lib/team-totals.ts).
import React, { useEffect, useState } from "react";
import { callApi } from "./lib/api.js";
import { secondaryButton } from "./ui.jsx";

const few = (n) => (n === null ? "Under 5" : n);
const percent = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : "None");

export default function TeamTotals() {
  const [state, setState] = useState({ loading: true });
  const load = () => {
    setState({ loading: true });
    callApi("team-tools", { action: "totals" }).then((t) => setState({ t }), (e) => setState({ error: e.message }));
  };
  useEffect(load, []);
  if (state.loading) return <p role="status">Counting…</p>;
  if (state.error) return <><p role="alert">{state.error}</p><button type="button" style={secondaryButton} onClick={load}>Try again</button></>;
  const t = state.t;
  const groups = [
    ["Claims", [["Live claims", t.published], ["Team reviewed", `${t.reviewed} (${percent(t.reviewed, t.published)})`], ["Under review", t.under_review], ["With a PubMed study", percent(t.with_pubmed, t.published)]]],
    ["People", [["Accounts", t.accounts], ["Signed in, last 7 days", few(t.active7)], ["Signed in, last 30 days", few(t.active30)], ["Claims saved to accounts", t.saved]]],
    ["Asked and reported", [["Claims requested", t.requests], ["Requests waiting", t.requests_open], ["Problems reported", t.reports], ["Reports waiting", t.reports_open]]],
  ];
  return (
    <>
      {groups.map(([title, rows]) => (
        <section key={title} className="card totals" aria-label={title}>
          <h2>{title}</h2>
          <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
      ))}
      <p className="meta" style={{ lineHeight: 1.5 }}>Totals only. MedCheck doesn't track what each person reads or answers: that stays on their own device, so it isn't counted here. People who use MedCheck without an account aren't counted either.</p>
    </>
  );
}
