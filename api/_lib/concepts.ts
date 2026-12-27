// Turns a claim into the ideas a study has to be about, each with the other names papers use for it
// ("strength training" is also "resistance training"). Code does this from a fixed list, so no AI
// picks search words (the team's decision on Dec 17). Used by the direct search (quicklinks.ts) to
// find and rank studies, and by the nightly job to see how well studied a claim is.
import { quickWords } from "./words.js";
import { FILTERS, type PubMedRecord } from "./pubmed.js";

/** Names for the same thing. Any one of them in a claim searches for all of them. Add a line when
 *  a claim finds off-topic studies because papers use another name. Longer phrases match first. */
export const SAME_IDEA: string[][] = [
  ["strength training", "resistance training", "weight training", "weightlifting", "lifting weights"],
  ["all-nighters", "all-nighter", "sleep deprivation", "sleep loss"],
  ["hand sanitizer", "hand rub", "hand sanitiser", "alcohol-based"],
  ["soda", "soft drinks", "sugar-sweetened beverages", "carbonated beverages"],
  ["whitening strips", "tooth whitening", "tooth bleaching", "hydrogen peroxide"],
  ["wearing glasses", "eyeglasses", "spectacles", "spectacle wear", "undercorrection"],
  ["eyes", "eye", "vision", "visual acuity", "myopia"],
  ["weaker", "worse", "progression", "deterioration"],
  ["damage", "damages", "harm", "erosion", "microhardness", "roughness", "demineralization"],
  ["bulk up", "bulk", "hypertrophy", "muscle mass"],
  ["belly fat", "abdominal fat", "visceral fat"],
  ["adolescents", "adolescent", "teenagers", "teens", "youth", "young people"],
  ["children", "child", "pediatric"],
  ["safe", "safety", "injury", "injuries", "adverse"],
  ["focus", "attention", "concentration", "cognitive"],
  ["memory", "cognition", "cognitive"],
  ["multitasking", "task switching", "dual task"],
  ["productive", "productivity", "task performance", "response time"],
  ["tests", "exam", "academic performance", "cognitive performance"],
  ["grades", "academic performance", "academic achievement"],
  ["laughing", "laughter", "humor therapy", "humour therapy"],
  ["loneliness", "lonely", "social isolation"],
  ["immune", "immunity"],
  ["digestion", "digestive", "gastric", "gastrointestinal", "reflux"],
  ["hydrating", "hydrates", "hydration", "rehydration"],
  ["dehydrates", "dehydration", "hydration", "fluid balance"],
  ["stunted growth", "stunts growth", "stunts your growth", "stunting", "linear growth", "body height", "bone"],
  ["growth", "height"],
  ["appetite", "satiety", "hunger", "food intake"],
  ["sunburned", "sunburn", "ultraviolet"],
  ["teeth", "tooth", "dental", "enamel"],
  ["stain", "stains", "staining", "stained", "discoloration", "discolouration", "color stability", "colour stability", "tooth color", "color change", "pigmentation"],
  ["rots", "rot", "caries", "cavities", "erosion"],
  ["brushing", "toothbrushing"],
  ["heart attacks", "heart attack", "myocardial infarction", "cardiovascular", "coronary"],
  ["heart", "cardiovascular", "cardiac"],
  ["nearsightedness", "myopia"],
  ["phone", "phones", "smartphone", "mobile phone"],
  ["pimples", "acne"],
  ["mood", "affect", "depressive"],
  ["women", "female", "sex differences"],
  ["lose weight", "weight loss"],
  ["counting calories", "calorie counting", "calorie restriction", "self-monitoring"],
  ["darker skin", "dark skin", "skin of color", "pigmented skin"],
  ["white bread", "refined grain", "refined grains"],
  ["dark bread", "whole grain", "wholegrain", "rye bread"],
  ["heart disease", "cardiovascular disease", "coronary"],
  ["energy drinks", "energy drink"],
  ["learning styles", "learning style"],
  ["pickle juice"],
  ["colds and the flu", "colds and flu", "cold and flu", "common cold", "influenza", "upper respiratory tract infections"],
  ["catch a cold", "catching a cold", "get a cold", "colds", "common cold", "respiratory infection", "respiratory tract infection"],
  ["flu", "influenza"],
  ["cold weather", "cold exposure", "cold temperature", "low temperature", "chilling"],
  ["dirty skin", "washing", "face washing", "cleansing", "cleanser"],
  ["cracking your knuckles", "cracking knuckles", "knuckle cracking", "knuckles", "joint cracking", "knuckle popping"],
  ["herbal", "herbal medicine", "herbal products", "dietary supplements"],
  ["safer", "safety", "adverse effects", "toxicity"],
  ["detox", "detoxification", "juice cleanse", "juice cleanses", "cleanses"],
  ["carrots", "carrot", "beta-carotene", "vitamin a"],
  ["night vision", "dark adaptation", "night blindness"],
  ["dim light", "low light", "poor lighting", "illumination"],
  ["coconut water"],
  ["muscle memory"],
  ["breast cancer"],
  ["green tea"], ["black tea"], ["apple cider vinegar"], ["red meat"], ["processed meat"], ["blue light"], ["dark chocolate"],
  ["artificial sweeteners", "sweeteners", "aspartame", "sucralose"],
  ["blood sugar", "blood glucose", "glycemic", "glycaemic"], ["blood pressure", "hypertension"],
  ["intermittent fasting", "time-restricted eating", "alternate-day fasting"], ["gut health", "gut microbiota", "gut microbiome"],
  ["dark circles", "dark eye circles", "eye circles", "under-eye circles", "periorbital hyperpigmentation", "infraorbital dark circles", "puffy eyes"],
  ["behavior", "behaviour", "hyperactivity", "attention deficit"],
  ["sugar", "sucrose", "sugars"],
  ["sleeping on your left side", "left side", "left lateral", "sleep position", "sleeping position"],
];

// Words that say how a claim is worded, not what it is about. A paper wouldn't use them.
const WORDING = new Set(("works work well single day days every just real instantly easily best right change " +
  "need needed needs higher lower raises lowers increases increase reduces reduce improves improve boosts boost " +
  "prevents prevent stops stop linked aids aid plain common healthy unhealthy harmful " +
  "drink drinking eat eating take taking wear wearing use using before after like way dont cant system " +
  "protect protects avoid state mind treat treats treated directly automatically dramatically permanently " +
  "caused clear body your remove removes bags bag").split(" "));

// "Vitamin D" is one idea. Without this the "D" is lost and vitamin C papers come up.
const VITAMIN = / (vitamins? (?:[a-k]|b-?\d{1,2}|d3|k2)) /;
const VITAMIN_NAMES: Record<string, string[]> = { c: ["ascorbic acid"], d: ["cholecalciferol", "25-hydroxyvitamin d"], e: ["tocopherol"], b12: ["cobalamin"], a: ["retinol"] };

const MAX_IDEAS = 4;
const flat = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9-]+/g, " ").trim()} `;

/** The ideas in a claim, each as the names to search for, the claim's own word first. Pure. */
export function claimIdeas(claim: string): string[][] {
  let left = flat(claim);
  const found: { at: number; names: string[] }[] = [];
  const vitamin = left.match(VITAMIN);
  if (vitamin) {
    const at = vitamin.index!, name = vitamin[1].replace("vitamins", "vitamin");
    found.push({ at, names: [name, ...(VITAMIN_NAMES[name.split(" ")[1].replace("-", "")] ?? [])] });
    left = left.slice(0, at + 1) + " ".repeat(vitamin[1].length) + left.slice(at + 1 + vitamin[1].length);
  }
  const names = SAME_IDEA.flatMap((group) => group.map((name) => ({ name, group })))
    .filter((x) => x.name.includes(" ") || x.name.includes("-"))
    .sort((a, b) => b.name.length - a.name.length);
  for (const { name, group } of names) {
    const at = left.indexOf(` ${name} `);
    if (at < 0) continue;
    // Two names for one idea in the same claim ("dirty skin ... washing") are one idea.
    if (found.some((f) => f.names.length === group.length && group.every((n) => f.names.includes(n)))) {
      left = left.replace(` ${name} `, " ");
      continue;
    }
    found.push({ at, names: [name, ...group.filter((n) => n !== name)] });
    // Blanked out, not removed, so the other words keep their places.
    left = left.slice(0, at + 1) + " ".repeat(name.length) + left.slice(at + 1 + name.length);
  }
  for (const word of quickWords(left, 12)) {
    if (WORDING.has(word) || word === "health") continue;
    const group = SAME_IDEA.find((g) => g.includes(word));
    if (group && found.some((f) => group.every((n) => f.names.includes(n)))) continue;
    const at = left.indexOf(` ${word} `);
    found.push({ at: at < 0 ? left.length : at, names: [word, ...(group ?? []).filter((n) => n !== word)] });
  }
  const ideas = found.sort((a, b) => a.at - b.at).map((f) => f.names).slice(0, MAX_IDEAS);
  // "Energy drinks are bad for you" names one thing and asks about health in general.
  return ideas.length === 1 ? [ideas[0], ["health", "risk", "adverse effects"]] : ideas;
}

/** The PubMed search for a claim's ideas: every idea must be there, under any of its names. Pure. */
export function ideasTerm(ideas: string[][], filter: string): string {
  const groups = ideas.map((names) => `(${names.map((n) => `"${n}"[tiab]`).join(" OR ")})`);
  return `${groups.join(" AND ")} AND ${filter} AND ${FILTERS.base}`;
}

/** How many of the claim's ideas a text names. */
const ideasIn = (text: string, ideas: string[][]) => {
  const t = flat(text);
  return ideas.filter((names) => names.some((n) => t.includes(` ${n.replace(/s$/, "")}`))).length;
};

// Studies of people being treated for one illness say little about people in general.
const PATIENT_GROUP = /\b(cancer|oncolog\w*|chemotherapy|tumou?rs?|surg(ery|ical)|postoperative|dialysis|transplant\w*|stroke|dementia|parkinson\w*|schizophreni\w*|intensive care|critically ill|HIV|cystic fibrosis|cerebral palsy)\b/i;

/** True when a study's title names a patient group the claim says nothing about. Pure. */
export const otherPatients = (title: string, claim: string) => PATIENT_GROUP.test(title) && !PATIENT_GROUP.test(claim);

// Lab tests of man-made dental and medical materials say little about people's own bodies.
const MATERIAL = /\b(dental materials|peek|pekk|polyether\w*|composites?|resins?|ceramics?|zirconia|dentures?|veneers?|brackets?|aligners?|acrylic|3d-printed|cad.?cam|glass ionomers?|restorative materials?|elastomer\w*|porcelain)\b/i;
/** True when a study's title is about a man-made material the claim doesn't mention. Pure. */
export const madeMaterial = (title: string, claim: string) => MATERIAL.test(title) && !MATERIAL.test(claim);

// What people believe or say about a thing isn't a test of it.
const ATTITUDES = /\b(hesitan\w*|refus\w*|beliefs?|attitudes?|perceptions?|misinformation|parental knowledge|parenting practices|knowledge,? attitudes?)\b/i;
/** True when a study's title is about opinions of a thing, and the claim isn't. Pure. */
export const aboutAttitudes = (title: string, claim: string) => ATTITUDES.test(title) && !ATTITUDES.test(claim);

/** Which of the claim's ideas a text names, by position. Pure. */
export const ideasNamed = (text: string, ideas: string[][]): number[] => {
  const t = flat(text);
  return ideas.flatMap((names, i) => (names.some((n) => t.includes(` ${n.toLowerCase().replace(/s$/, "")}`)) ? [i] : []));
};

/** Enough studies left over to drop the ones about other patients. */
const ENOUGH_LEFT = 4;

/** The best studies for a claim first: the ones naming most of its ideas, then the stronger designs.
 *  Studies of an unrelated patient group go last, and are left out when enough others remain. Pure. */
export function rankStudies(records: PubMedRecord[], claim: string, max: number): PubMedRecord[] {
  const ideas = claimIdeas(claim);
  const score = (r: PubMedRecord) => {
    const types = r.publicationTypes.join(" ").toLowerCase();
    const design = /meta-analysis|systematic review|guideline/.test(types) ? 2 : /randomized controlled trial/.test(types) ? 1 : 0;
    return 2 * ideasIn(r.title, ideas) + 2 * ideasIn(`${r.title} ${r.abstract}`, ideas) + design;
  };
  const byScore = (list: PubMedRecord[]) => list.map((r, i) => ({ r, i, s: score(r) }))
    .sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.r);
  const own = byScore(records.filter((r) => !otherPatients(r.title, claim)));
  const others = byScore(records.filter((r) => otherPatients(r.title, claim)));
  return (own.length >= ENOUGH_LEFT ? own : [...own, ...others]).slice(0, max);
}

/** How many reviews, guidelines and trials PubMed has on a claim. One free request, no AI. */
export async function countGoodStudies(claim: string, search: (term: string, retmax: number) => Promise<{ count: number }>): Promise<number> {
  const ideas = claimIdeas(claim);
  if (ideas.length < 2) return 0;
  return (await search(ideasTerm(ideas, `(${FILTERS.reviews} OR ${FILTERS.trials})`), 1)).count;
}
