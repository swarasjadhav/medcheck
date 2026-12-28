// "Why this rating?" on a claim's page. Plain code: it words the saved study notes (api/_lib/study-notes.ts)
// and the claim's own sources. When a claim has no notes it says so, and never guesses which studies agree.
import { studyKinds } from "./study-kinds.js";

// What decided the rating, for each written rule in api/_lib/rubric.ts.
const RULES = {
  good_against: "Good studies tested this and mostly didn't find what the claim says, so the evidence contradicts it.",
  good_for: "Good studies, including reviews or several large trials, keep finding what the claim says.",
  small_effect: "Good studies do find an effect, but it's small or only shows up in some people. That's why it isn't rated Strong.",
  mostly_links: "Most of the support comes from studies that found a link. A link alone can't show that one thing causes the other, so it isn't rated Strong.",
  no_review: "More evidence points toward the claim than against it, but no review, guideline or set of large trials backs it up yet.",
  good_disagree: "More evidence points toward the claim than against it, but the good studies don't agree often enough to call it Strong.",
  weak_support: "Some studies lean toward the claim, but none is a review, a guideline or a large trial. That's too weak to call.",
  only_links: "The studies on its side only found a link. A link can't show that one thing causes the other, so we can't call it yet.",
  single: "Only one study could be counted. One result that nobody has repeated isn't enough to settle a claim.",
  lone_against: "One study goes against the claim, and other good studies couldn't tell either way.",
  mixed: "The studies point in different directions, and neither side is clearly ahead.",
  too_little: "Too few good studies in people have tested this. That doesn't mean the claim is false.",
};

// The same idea for claims without notes, worded from the rating's own definition.
const BY_RATING = {
  strong: "Our team rated this Strong because well-designed studies or reviews support it.",
  limited: "Our team rated this Limited because there is some support, but it's modest or comes with limits.",
  unclear: "Our team rated this Unclear because the studies are too few, too weak, or don't agree.",
  contradicts: "Our team rated this Contradicts because good-quality studies go against it.",
};
const BY_RATING_AI = {
  strong: "It's rated Strong because the sources describe good studies that support it.",
  limited: "It's rated Limited because the sources show some support, but it's modest or comes with limits.",
  unclear: "It's rated Unclear because the sources are too few, too weak, or don't agree.",
  contradicts: "It's rated Contradicts because the sources go against it.",
};

const sameUrl = (a, b) => String(a || "").replace(/\/+$/, "").toLowerCase() === String(b || "").replace(/\/+$/, "").toLowerCase();

/** The claim's sources with what each one found, in the order of the source list. `number` matches the list. */
export function notedSources(topic, notes) {
  if (!notes) return [];
  return topic.sources.flatMap((source, i) => {
    const note = notes.studies.find((n) => (n.pmid ? n.pmid === source.pmid : sameUrl(n.url, source.url)));
    return note ? [{ source, number: i + 1, ...note }] : [];
  });
}

/** Which way the counted sources point: [{ id, label, level, list }], without empty groups. */
export function sides(noted) {
  const counted = noted.filter((n) => n.counted);
  return [
    { id: "supports", label: "Point toward the claim", level: "strong" },
    { id: "against", label: "Point against the claim", level: "contradicts" },
    { id: "mixed", label: "Mixed results", level: "unclear" },
    { id: "unclear", label: "Couldn't tell", level: "none" },
  ].map((g) => ({ ...g, list: counted.filter((n) => n.finding === g.id) })).filter((g) => g.list.length > 0);
}

/** Do the sources agree? One plain sentence, or null when there's too little to say. */
export function agreement(noted) {
  const count = (f) => noted.filter((n) => n.counted && n.finding === f).length;
  const [yes, no, mixed, unclear] = ["supports", "against", "mixed", "unclear"].map(count);
  const all = yes + no + mixed + unclear;
  if (all < 2) return null;
  if (yes && no) return "No. Some sources point toward the claim and others point against it.";
  if (!yes && !no && !mixed) return "None of the sources gave a clear answer about this claim.";
  if (yes === all) return "Yes. Every source we counted points toward the claim.";
  if (no === all) return "Yes. Every source we counted points against the claim.";
  if (mixed && !yes && !no) return "Not really. The sources that gave an answer found mixed results.";
  return `Partly. ${yes ? "Some sources point toward the claim" : "Some sources point against the claim"}, and the others ${mixed ? (unclear ? "found mixed results or couldn't tell" : "found mixed results") : "couldn't tell"}.`;
}

/** Everything the section shows. @param {any} topic @param {any} [evidence] */
export function whyRating(topic, evidence = null) {
  const notes = evidence?.notes ?? null;
  const noted = notedSources(topic, notes);
  const kinds = studyKinds(topic.sources);
  const total = topic.sources.length;
  const links = noted.filter((n) => n.counted && n.link_only).length;
  const counted = noted.filter((n) => n.counted).length;
  const ai = topic.checkedBy === "ai_checker";
  return {
    lead: (noted.length > 0 && RULES[notes.rule]) || (ai ? BY_RATING_AI : BY_RATING)[topic.verdict],
    noted, sides: sides(noted), agree: agreement(noted),
    best: kinds[0] ? `The strongest kind of source here is ${/^[aeiou]/i.test(kinds[0].type) ? "an" : "a"} ${kinds[0].type.toLowerCase()}. It ${kinds[0].means[0].toLowerCase()}${kinds[0].means.slice(1)}.`
      : total === 1 ? "It rests on one source, so read it with extra care." : null,
    thin: total <= 2,
    links: links > 0 ? `${links} of the ${counted} counted ${counted === 1 ? "source" : "sources"} only found a link. That shows two things go together, not that one causes the other.` : null,
    hasNotes: noted.length > 0,
  };
}

/** Splits the explanation so each sentence can carry the numbers of the sources it came from:
 *  [{ text, numbers }]. Joined together, the text is exactly the explanation. */
export function citedText(topic, notes) {
  const text = topic.explanation || "";
  const marks = [];
  for (const s of notes?.sentences ?? []) {
    const at = text.indexOf(s.text);
    if (at < 0) continue; // edited since, so its sources can't be sure
    const numbers = topic.sources.flatMap((src, i) => (s.pmids.includes(src.pmid) || s.urls.some((u) => sameUrl(u, src.url)) ? [i + 1] : []));
    if (numbers.length) marks.push({ end: at + s.text.length, numbers });
  }
  marks.sort((a, b) => a.end - b.end);
  const out = [];
  let from = 0;
  for (const m of marks) {
    if (m.end <= from) continue;
    out.push({ text: text.slice(from, m.end), numbers: m.numbers });
    from = m.end;
  }
  if (from < text.length) out.push({ text: text.slice(from), numbers: [] });
  return out;
}
