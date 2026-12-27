// Shared setup for the scripts. Keys come from your own terminal environment, never from the repo.
import { makeGen } from "../api/_lib/gemini.js";
import { createClient } from "@supabase/supabase-js";

export function need(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}. Set it in your terminal first (see docs/ai-setup.md). Never commit keys.`);
    process.exit(1);
  }
  return v;
}

export function db() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || need("SUPABASE_URL");
  return createClient(url, need("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
}

export function gemini() {
  if (process.env.CLAUDE_TEAM_DRAFTS === "true") need("ANTHROPIC_API_KEY");
  else need("GEMINI_API_KEY");
  return makeGen();
}
