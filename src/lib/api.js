// Calls MedCheck's own server functions (the api/ folder on Vercel), signed in as the current person.
import { publicOrigin } from "../config.js";
import { supabase } from "./supabase.js";

export async function callApi(path, body) {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  let res;
  try {
    res = await fetch(`${publicOrigin()}/api/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    // No answer at all: the browser says "Failed to fetch" (dropped connection, Wi-Fi, sleep).
    const err = new Error("The connection to MedCheck dropped before the server answered.");
    err.network = true;
    throw err;
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    // no JSON body
  }
  if (!res.ok) {
    const err = new Error(data.error || `Something went wrong (${res.status}). Please try again.`);
    err.status = res.status;
    err.retry = data.retry === true;
    err.reason = typeof data.reason === "string" ? data.reason : "";
    throw err;
  }
  return data;
}

// A public GET from MedCheck's own server functions (cached by Vercel, no sign-in needed).
export async function getApi(path, params) {
  const res = await fetch(`${publicOrigin()}/api/${path}?${new URLSearchParams(params)}`);
  let data = {};
  try {
    data = await res.json();
  } catch {
    // no JSON body
  }
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status}). Please try again.`);
  return data;
}
