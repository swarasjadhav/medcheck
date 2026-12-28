// One way to ask a free research database again when it is busy or down, waiting longer each time.
// Used for Europe PMC, ClinicalTrials.gov, MedlinePlus and OpenAlex. PubMed has its own (pubmed.ts),
// because it also has a speed limit to keep to.
const DELAYS_MS = [400, 900, 1800, 3000];
let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Tests don't wait. */
export function _setRetrySleep(f: (ms: number) => Promise<void>) { sleep = f; }

/** Asks up to 5 times. Only a dropped connection, "too many requests" (429) and server errors (5xx) are
 *  worth asking again: a refused or badly written search would fail the same way. A timeout isn't
 *  repeated, because it has already used the time another try would need. */
export async function askAgain(ask: () => Promise<Response>): Promise<Response> {
  for (let i = 0; ; i++) {
    const last = i === DELAYS_MS.length;
    try {
      const res = await ask();
      if (last || (res.status !== 429 && res.status < 500)) return res;
    } catch (e) {
      if (last || /Timeout|Abort/.test((e as Error)?.name ?? "")) throw e;
    }
    await sleep(DELAYS_MS[i]);
  }
}
