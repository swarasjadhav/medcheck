// Shared helpers for the server functions in api/. Server only: uses the Supabase SECRET key.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";

// The phone apps load from these addresses, so they need permission to call the API.
const NATIVE_APP_ORIGINS = ["capacitor://localhost", "https://localhost", "http://localhost", "http://localhost:5173"];

export function allowCors(req: VercelRequest, res: VercelResponse) {
  const origin = req.headers.origin;
  if (origin && NATIVE_APP_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  }
}

export function adminClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

/** The signed-in person, checked with Supabase. Null if the token is missing or wrong. */
export async function userFromRequest(admin: SupabaseClient, req: VercelRequest) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data?.user ? null : data.user;
}

export async function isTeamMember(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await admin.from("team_members").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(data);
}

/** Starts a POST handler: CORS, method check. Returns false if the response is already sent. */
export function startPost(req: VercelRequest, res: VercelResponse): boolean {
  allowCors(req, res);
  if (req.method === "OPTIONS") { res.status(204).end(); return false; }
  if (req.method !== "POST") { res.status(405).json({ error: "Use POST." }); return false; }
  return true;
}

export const dailyBudgetUsd = () => {
  const n = Number(process.env.AI_DAILY_BUDGET_USD ?? "0.5");
  return Number.isFinite(n) && n >= 0 ? n : 0.5;
};
