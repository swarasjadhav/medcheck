// What someone wants to see more of, picked in the welcome tour or changed later from the Feed or Account.
// Kept only on this device and never sent anywhere. Picking nothing means a bit of everything.
import { categoriesOf } from "./categories.js";
import { provenance } from "./provenance.js";

const KEY = "medcheck.interests.v1";

/** Each interest covers one or more topics (categories.js), or one rating. */
export const INTERESTS = [
  { id: "nutrition", label: "Nutrition", topics: ["food", "drinks", "vitamins"] },
  { id: "mental", label: "Mental wellness", topics: ["mind"] },
  { id: "fitness", label: "Fitness science", topics: ["fitness"] },
  { id: "sleep", label: "Sleep", topics: ["sleep"] },
  { id: "skin", label: "Skin and hair", topics: ["beauty"] },
  { id: "illness", label: "Colds, germs and vaccines", topics: ["colds", "medicine"] },
  { id: "body", label: "Body, teeth and eyes", topics: ["body", "teeth", "eyes"] },
  { id: "smoking", label: "Smoking and vaping", topics: ["smoking"] },
  { id: "myths", label: "Common health myths", level: "contradicts" },
];

export function readInterests(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || "[]");
    return Array.isArray(list) ? INTERESTS.map((i) => i.id).filter((id) => list.includes(id)) : [];
  } catch {
    return [];
  }
}

export function saveInterests(ids, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(ids));
  } catch {
    // storage full or blocked: the Feed just shows a bit of everything
  }
}

export function matchesInterests(topic, ids) {
  const topics = categoriesOf(topic);
  return INTERESTS.some((i) => ids.includes(i.id) && (i.level ? topic.verdict === i.level : i.topics.some((t) => topics.includes(t))));
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** Mixes a list so the same subject doesn't come up twice in a row when there's something else to show. */
function spread(list) {
  const waiting = [...list], out = [];
  let before = null;
  while (waiting.length) {
    const i = Math.max(0, waiting.findIndex((t) => categoriesOf(t)[0] !== before));
    const [next] = waiting.splice(i, 1);
    before = categoriesOf(next)[0];
    out.push(next);
  }
  return out;
}

/** The Feed's order. Claims a person has reviewed always come before claims still under review. Inside each
 *  part: your interests first, then new to you before already read. The mix changes every day, and never
 *  depends on what gets the most taps.
 *  @param {any[]} topics @param {{ interests?: string[], read?: string[], day?: string }} [options] */
export function orderFeed(topics, { interests = [], read = [], day = "" } = {}) {
  const seen = new Set(read);
  const place = (t) => (provenance(t).kind === "team" ? 0 : 4) + (seen.has(t.id) ? 2 : 0) + (interests.length && !matchesInterests(t, interests) ? 1 : 0);
  const parts = Array.from({ length: 8 }, () => []);
  for (const t of topics) parts[place(t)].push(t);
  return parts.flatMap((p) => spread(p.map((t) => [hash(day + t.id), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t)));
}
