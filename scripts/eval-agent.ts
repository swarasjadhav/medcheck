// The accuracy test. Run it before turning on publishing without a person, and again after any
// change to the prompts, the rubric or the models. It does NOT write to the database.
//
// It runs the drafter and the checker on the claims the team already rated by hand, plus tricky
// test claims, and writes eval-results/<date>.csv. The cases and the pass bar are in
// src/lib/accuracy-score.js, written before seeing any results. Don't loosen the bar after a run.
// The Review screen's "Accuracy test" tab runs the same test on the server, with no setup.
//
//   npx tsx scripts/eval-agent.ts
// Needs GEMINI_API_KEY, NCBI_API_KEY, NCBI_EMAIL. Free on Google's free tier if the run fits in
// the day's limits (see Google AI Studio); on the paid tier, an estimated 50 cents or less for the
// whole run with the default models. The script prints the cost from token counts.
import { mkdir, writeFile } from "node:fs/promises";
import { runEvalCase, type EvalRow } from "../api/_lib/accuracy.js";
import { EVAL_CASES, MIN_MATCH, MIN_PASSED, TEAM_CASES, scoreEval } from "../src/lib/accuracy-score.js";
import { gemini, need } from "./_env.js";

const csv = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

async function main() {
  need("NCBI_EMAIL");
  const client = gemini();
  const lines: string[] = ["claim,team_rating,ai_status,ai_rating,checker_passed,checker_rating,reasons"];
  const results: EvalRow[] = [];
  for (const c of EVAL_CASES) {
    const r = await runEvalCase(c, client);
    results.push(r);
    lines.push([r.claim, r.team ?? "", r.status, r.rating ?? "", r.pass, r.checker_rating ?? "", r.reasons.join(" | ")].map(csv).join(","));
    if (!c.tricky) {
      const checker = r.status === "ai_draft" ? (r.pass ? "passed" : "failed") : "not run";
      console.log(`${r.rating === r.team ? "MATCH " : "DIFF  "} team ${r.team}, AI ${r.rating ?? r.status}, checker ${checker}: ${r.claim}`);
    }
  }

  await mkdir("eval-results", { recursive: true });
  const out = `eval-results/${new Date().toISOString().slice(0, 10)}.csv`;
  await writeFile(out, lines.join("\n") + "\n");
  const s = scoreEval(results);
  console.log(`\nStrong/Contradicts flips: ${s.flips} (must be 0)`);
  console.log(`Passed the checker: ${s.passed} of ${TEAM_CASES} (needs ${MIN_PASSED}); rating matches the team in ${s.matched} of those (${Math.round(s.matchRate * 100)}%, needs ${MIN_MATCH * 100}%)`);
  console.log(`Tricky claims that got through: ${s.trickyLeaks} (must be 0)`);
  console.log(`Estimated AI cost: $${s.spent.toFixed(2)}. Results: ${out}`);
  console.log(s.ok
    ? "\nPASSED. Read the passing drafts next to their sources once, then record today's date (docs/ai-double-check.md)."
    : "\nNOT PASSED. Keep publishing without a person and the weekly job turned off, and fix the prompts or rubric first.");
  process.exit(s.ok ? 0 : 1);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
