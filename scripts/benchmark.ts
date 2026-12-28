// The 100-claim benchmark (benchmark/claims.json). It never writes to the database.
//
//   npx tsx scripts/benchmark.ts retrieval            free, no AI: does the search find the known papers?
//   npx tsx scripts/benchmark.ts verdict              needs GEMINI_API_KEY, costs money: do the verdicts fit?
//   ... --only 1-25   just those claims     ... --refs   just the claims with a known paper
//   ... --set held-out-2   another set of claims, benchmark/held-out-2.json
//   ... --adjust      with a known paper, but not the held-out ones: for trying out changes to the search
//
// Results go in benchmark/results/<kind>.jsonl, one line per claim. A claim that already has a finished
// line is skipped, so a stopped run carries on. Delete the file to start again.
// Outages are tested apart from this, in tests/research.test.ts.
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { retrievalRow, scoreRetrieval, scoreVerdicts, fit, type Benchmark, type RetrievalRow, type VerdictRow } from "../api/_lib/benchmark.js";
import { draftFromEvidence } from "../api/_lib/evidence-draft.js";
import { getEvidence } from "../api/_lib/evidence.js";
import { checkAndFix } from "../api/_lib/repair.js";
import { gemini } from "./_env.js";

const [kind, ...args] = process.argv.slice(2);
const pmidOf = (url: string) => /pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/.exec(url)?.[1];

async function main() {
  if (kind !== "retrieval" && kind !== "verdict") throw new Error("Say which test to run: retrieval or verdict.");
  const set = args.includes("--set") ? args[args.indexOf("--set") + 1] : "claims";
  if (!/^[a-z0-9-]+$/.test(set ?? "")) throw new Error("Name a file in benchmark/, such as --set held-out-2.");
  const name = set === "claims" ? kind : `${set}-${kind}`;
  const bench = JSON.parse(await readFile(`benchmark/${set}.json`, "utf8")) as Benchmark;
  const only = /^(\d+)-(\d+)$/.exec(args[args.indexOf("--only") + 1] ?? "");
  let claims = bench.claims;
  if (args.includes("--only") && only) claims = claims.slice(Number(only[1]) - 1, Number(only[2]));
  if (args.includes("--refs")) claims = claims.filter((c) => c.must_find.length);
  if (args.includes("--adjust")) claims = claims.filter((c) => c.must_find.length && !c.held_out);

  await mkdir("benchmark/results", { recursive: true });
  const file = `benchmark/results/${name}.jsonl`;
  const lines = (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as RetrievalRow | VerdictRow);
  const finished = (r: RetrievalRow | VerdictRow) => ("complete" in r ? r.complete : r.status !== "incomplete_search");
  const done = new Set(lines.filter(finished).map((r) => r.claim));
  const gen = kind === "verdict" ? gemini() : null;

  for (const c of claims.filter((x) => !done.has(x.claim))) {
    const start = Date.now();
    let row: RetrievalRow | VerdictRow;
    if (!gen) {
      row = retrievalRow(c, await getEvidence(c.claim, { fresh: true }), Math.round((Date.now() - start) / 100) / 10);
      console.log(`${row.complete ? "ok  " : "FAIL"} ${row.seconds}s found ${row.discovered}, read ${row.read}${row.must_find.map((m) => `, ${m.pmid} ${m.read ? "read" : m.found ? "found, not read" : "MISSED"}`).join("")}: ${c.claim}`);
    } else {
      const drafted = await draftFromEvidence(c.claim, { gen });
      const { draft, check } = drafted.status === "ai_draft" ? await checkAndFix(c.claim, drafted, { gen }) : { draft: drafted, check: null };
      const known = new Set(draft.found ?? []);
      row = {
        claim: c.claim, category: c.category, status: draft.status,
        verdict: drafted.assessment?.verdict ?? null, confidence: drafted.assessment?.confidence ?? null,
        checker_passed: check?.pass ?? false, checker_reasons: check?.reasons ?? [],
        invented_citations: (draft.sources ?? []).flatMap((s) => pmidOf(s.url) ?? []).filter((id) => !known.has(id)),
        cost_usd: draft.cost_usd,
      };
      console.log(`${fit(row).padEnd(10)} ${row.verdict ?? row.status} (${row.confidence ?? "-"}), draft label ${c.category}: ${c.claim}`);
    }
    lines.push(row);
    await appendFile(file, `${JSON.stringify(row)}\n`);
  }

  // The last line for a claim wins: a claim that failed may have been run again.
  const latest = [...new Map(lines.map((r) => [r.claim, r])).values()];
  const score = kind === "retrieval" ? scoreRetrieval(latest as RetrievalRow[]) : scoreVerdicts(latest as VerdictRow[]);
  await writeFile(`benchmark/results/${name}-summary.json`, `${JSON.stringify({ run_at: new Date().toISOString(), labels_reviewed_by: bench.reviewed_by, ...score }, null, 1)}\n`);
  console.log(JSON.stringify(score, null, 1));
  if (kind === "verdict" && !bench.reviewed_by) console.log("\nNobody has confirmed the expected answers yet, so this score isn't proof of accuracy.");
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
