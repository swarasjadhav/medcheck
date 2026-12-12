// Copies the 20 claims built into the app (src/topics-data.js) into Supabase, once.
// They were written and checked by the team, so they're marked checked_by = 'team'.
// Safe to run again: it updates the same rows.
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... npx tsx scripts/migrate-claims.ts
import { TOPICS } from "../src/topics-data.js";
import { db } from "./_env.js";

type Topic = {
  id: string; claim: string; aliases?: string[]; verdict: string; short: string; explanation: string;
  limitations: string; wouldChange: string; caution?: string; reviewedOn?: string;
  sources: { title: string; publisher?: string; year?: number; url: string; type?: string }[];
};

const pmidFrom = (url: string) => url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})/)?.[1] ?? null;

async function main() {
  const admin = db();
  for (const t of TOPICS as Topic[]) {
    const { error } = await admin.from("claims").upsert({
      id: t.id, claim: t.claim, aliases: t.aliases ?? [], verdict: t.verdict, short: t.short,
      explanation: t.explanation, limitations: t.limitations, would_change: t.wouldChange,
      caution: t.caution ?? null, reviewed_on: t.reviewedOn ?? null, status: "published",
      ai_assisted: false, checked_by: "team",
    });
    if (error) throw new Error(`${t.id}: ${error.message}`);
    await admin.from("sources").delete().eq("claim_id", t.id);
    const rows = t.sources.map((s, i) => ({
      claim_id: t.id, position: i, title: s.title, publisher: s.publisher ?? null, year: s.year ?? null,
      url: s.url, pmid: pmidFrom(s.url), study_type: s.type ?? null,
    }));
    const { error: sErr } = await admin.from("sources").insert(rows);
    if (sErr) throw new Error(`${t.id} sources: ${sErr.message}`);
    console.log(`Copied ${t.id} (${rows.length} sources)`);
  }
  console.log(`Done: ${TOPICS.length} claims.`);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
