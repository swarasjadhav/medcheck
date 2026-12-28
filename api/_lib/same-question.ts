// One saved search and one saved answer for the same question asked in different words, so it isn't
// searched, or paid for, twice: "Does coffee stain teeth?" and "Can coffee make my teeth yellow?".
//
// It is careful on purpose. Two questions share an answer only when every word that carries meaning is
// the same, or is in the short list below. Anything else (a group of people, "never", "cure" against
// "help", an amount) keeps them apart. A missed match costs one more search. A wrong match would give
// someone the answer to a different question.

/** Different words for exactly the same thing. Not for things that are only related: the longer list in
 *  concepts.ts is for finding studies, and is too loose to decide that two questions are the same. */
const EXACT: [string, string[]][] = [
  ["tooth", ["teeth", "dental"]],
  ["stain", ["stains", "staining", "stained", "discolor", "discolors", "discolour", "discolours", "discoloration", "discolouration", "yellow", "yellowing"]],
  ["common cold", ["common colds", "the cold", "a cold", "colds"]],
  ["flu", ["influenza"]],
  ["child", ["children", "kids", "kid"]],
  ["teen", ["teens", "teenagers", "teenager", "adolescents", "adolescent"]],
  ["heart attack", ["heart attacks", "myocardial infarction"]],
  ["high blood pressure", ["hypertension"]],
  ["weight loss", ["lose weight", "losing weight", "lost weight"]],
  ["weight gain", ["gain weight", "gaining weight"]],
  ["myopia", ["nearsightedness", "nearsighted", "short sightedness"]],
  ["vitamin c", ["ascorbic acid"]],
  ["phone", ["phones", "smartphone", "smartphones", "cell phone", "cell phones", "mobile phone", "mobile phones"]],
  ["mmr vaccine", ["mmr vaccines", "mmr shot", "mmr"]],
  ["knuckle cracking", ["cracking your knuckles", "cracking my knuckles", "cracking knuckles", "knuckle popping"]],
];
const SWAPS = EXACT.flatMap(([to, from]) => [to, ...from].map((f) => [f, to] as const)).sort((a, b) => b[0].length - a[0].length);

/** Words that only shape the sentence. "Not", "never", "all", "only" and the like are never dropped. */
const SHAPE = new Set("a an the is are was were be do does did can could will would it true that i you my your our their his her of to in on for really actually make makes making cause causes causing drinking eating taking get gets".split(" "));

/** The saved-answer key for a claim or question. Pure. */
export function questionKey(claim: string): string {
  let t = ` ${claim.toLowerCase().replace(/n['’]t\b/g, " not").replace(/\bcannot\b/g, "can not").replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}%.<>+-]+/gu, " ").replace(/[.-]+(?=\s|$)/g, "").trim()} `;
  // Only for color: the enamel is what gets stained. "Repairs enamel" and "repairs teeth" stay apart.
  if (/\b(stain|discolou?r|yellow)/.test(t)) t = t.replace(/ (natural )?(dental|tooth) enamel | natural (teeth|tooth) /g, " teeth ");
  // "Teeth yellow" from the longest phrase down, so "cell phones" isn't read as "phones" first.
  for (const [from, to] of SWAPS) t = t.replaceAll(` ${from} `, ` ${to.replaceAll(" ", "_")} `);
  // "Prevents" and "prevent", "eggs" and "egg".
  const words = t.trim().split(/\s+/).filter((w) => !SHAPE.has(w)).map((w) => (/[^sui]s$/.test(w) && w.length > 3 ? w.slice(0, -1) : w));
  if (words.length < 2) return t.trim().slice(0, 300);
  // What the claim is about stays first ("stress causes acne" isn't "acne causes stress"). A sentence
  // with "not" in it keeps its whole order, because where the "not" goes can change what it says.
  const [first, ...rest] = words;
  const fixed = rest.some((w) => /^(not|no|never|without|than|more|less|only|but|if|before|after|between|by|from|and|or)$/.test(w)) || /^(not|no|never|without)$/.test(first);
  return [first, ...(fixed ? rest : [...rest].sort())].join(" ").slice(0, 300);
}
