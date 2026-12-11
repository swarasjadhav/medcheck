// Shared setup for the scripts. Keys come from your own terminal environment, never from the repo.
import Anthropic from "@anthropic-ai/sdk";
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

export function claude() {
  need("ANTHROPIC_API_KEY");
  return new Anthropic();
}
