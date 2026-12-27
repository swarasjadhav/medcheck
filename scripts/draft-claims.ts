// Grows the claim list with AI. For each line in the file, the drafter (Gemini 3.1 Flash-Lite by
// default) finds PubMed studies and trusted health website pages and summarizes them, then the
// checker (Gemini 3.5 Flash-Lite by default) double-checks it against those sources.
//
// Every draft is saved to the team's review queue, with the checker's reasons, and nothing is shown
// until a team member approves it.
//
//   npx tsx scripts/draft-claims.ts data/claim-ideas.txt            (first 25 lines)
//   npx tsx scripts/draft-claims.ts data/claim-ideas.txt --from 25 --max 25
//
// Needs GEMINI_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY, NCBI_API_KEY, NCBI_EMAIL.
// On Google's free tier this costs nothing (within the daily limits shown in Google AI Studio).
// On the paid tier, about 2 to 3 cents a claim; the script prints the cost from token counts.
// It runs on your own computer, so it doesn't use or count toward the app's AI_DAILY_BUDGET_USD.
// At most 50 claims a run.
// Claims MedCheck already has (published, or a draft that wasn't rejected) are skipped for free.
import { readFile } from "node:fs/promises";
import { draftClaim, readers } from "../api/_lib/agent.js";
import { findDirectEvidence } from "../api/_lib/quicklinks.js";
import { makeFindSites } from "../api/_lib/sites.js";
import { saveAgentDraft } from "../api/_lib/drafts.js";
import { gate } from "../api/_lib/safety.js";
import { isKnown, knownClaims, remember } from "../api/_lib/dedupe.js";
import { checkAndFix } from "../api/_lib/repair.js";
import { gemini, db, need } from "./_env.js";

function arg(name: string, fallback: number) {
  const i = process.argv.indexOf(name);
  const n = i > 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

async function main() {
  const file = process.argv[2];
  if (!file || file.startsWith("--")) throw new Error("Usage: npx tsx scripts/draft-claims.ts data/claim-ideas.txt [--from 0] [--max 25]");
  need("NCBI_EMAIL");
  const from = arg("--from", 0), max = Math.min(arg("--max", 25), 50);
  const lines = (await readFile(file, "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const batch = lines.slice(from, from + max);
  const admin = db();
  const client = gemini();
  let spent = 0, saved = 0;
  const known = await knownClaims(admin);

  for (const raw of batch) {
    const g = gate(raw);
    if (!g.ok) { console.log(`SKIPPED (${g.kind}): ${raw}`); continue; }
    if (isKnown(known, g.text)) { console.log(`ALREADY HAVE IT: ${g.text}`); continue; }
    remember(known, g.text);
    try {
      const drafted = await draftClaim(g.text, { ...readers(client), findSites: makeFindSites(null), findDirect: (c) => findDirectEvidence(c), codeSearchOnly: true });
      spent += drafted.cost_usd;
      if (drafted.status !== "ai_draft") {
        console.log(`NO DRAFT (${drafted.status}${drafted.category ? `, ${drafted.category}` : ""}): ${g.text}`);
        if (drafted.status === "team_only") await admin.from("claim_requests").insert({ user_id: null, claim_text: g.text });
        continue;
      }
      const { draft, check } = await checkAndFix(g.text, drafted, { gen: client });
      spent += check.cost_usd;
      await saveAgentDraft(admin, g.text, draft, check);
      saved++;
      console.log(`${check.pass ? "PASSED CHECK" : "FAILED CHECK"} (${draft.rating}) ${g.text}` +
        (check.pass ? "" : `\n    ${check.reasons.join("\n    ")}`));
    } catch (e) {
      console.log(`ERROR: ${g.text}: ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`\n${saved} drafts saved for the team to review. Estimated AI cost this run: $${spent.toFixed(2)}.`);
  console.log(`Next batch: --from ${from + batch.length}`);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
