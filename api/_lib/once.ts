// The same question asked by several people at the same moment is searched, and paid for, once.
import type { SupabaseClient } from "@supabase/supabase-js";

const running = new Map<string, Promise<unknown>>();
/** Everyone in this copy of the server who asks for the same key while it's being worked on gets the same result. */
export function shared<T>(key: string, work: () => Promise<T>): Promise<T> {
  const now = running.get(key);
  if (now) return now as Promise<T>;
  const p = work().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}

/** Work that takes longer than this was cut off, so someone else may start. */
const STALE_MS = 4 * 60_000;
const ASK_EVERY_MS = 3_000;
type Options = { waitMs?: number; sleep?: (ms: number) => Promise<void> };

/** Across all copies of the server: one at a time for each key (table ai_work, migration 0013). Whoever
 *  comes second waits, then does its own work, which finds the first one's saved answer. When the table
 *  isn't there or doesn't answer, nobody waits. */
export async function oneAtATime<T>(admin: SupabaseClient, key: string, work: () => Promise<T>, opts: Options = {}): Promise<T> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const id = key.slice(0, 340), until = (opts.waitMs ?? 100_000) / ASK_EVERY_MS;
  let mine: string | null = null;
  for (let i = 0; i <= until; i++) {
    const at = new Date().toISOString();
    const { error } = await admin.from("ai_work").insert({ key: id, started_at: at });
    if (!error) { mine = at; break; }
    if (error.code !== "23505") break; // Anything but "someone has it": carry on without a turn.
    const { data } = await admin.from("ai_work").update({ started_at: at }).eq("key", id).lt("started_at", new Date(Date.now() - STALE_MS).toISOString()).select("key");
    if (data?.length) { mine = at; break; }
    await sleep(ASK_EVERY_MS);
  }
  try {
    return await work();
  } finally {
    if (mine) await admin.from("ai_work").delete().eq("key", id).eq("started_at", mine);
  }
}
