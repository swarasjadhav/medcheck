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
  ["children", "child", "kids", "pediatric"],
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
  ["stain", "stains", "staining", "stained", "discolor", "discolors", "discolored", "discoloration", "discolouration", "color stability", "colour stability", "tooth color", "color change", "pigmentation"],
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
  // Everyday phrases and what papers call them.
  ["broken bones", "broken bone", "break bones", "breaking bones", "fractures", "fracture"],
  ["early death", "dying early", "die early", "die young", "premature death", "mortality"],
  ["lifespan", "life span", "longevity", "life expectancy", "live longer", "longer life", "mortality"],
  ["older adults", "older people", "elderly", "seniors", "old age", "aging"],
  ["steps a day", "steps per day", "daily steps", "step count", "step counts"],
  ["muscle strength", "strength gains", "muscular strength"],
  ["medication", "medications", "medicine", "drug therapy", "pharmacotherapy"],
  // Medicines and products by the names people use at home.
  ["tylenol", "acetaminophen", "paracetamol"], ["advil", "motrin", "ibuprofen"], ["aleve", "naproxen"], ["benadryl", "diphenhydramine"],
  ["ozempic", "wegovy", "semaglutide", "glp-1 receptor agonists"], ["painkillers", "painkiller", "pain relievers", "analgesics", "anti-inflammatory agents"],
  ["antidepressants", "ssris", "selective serotonin reuptake inhibitors"], ["birth control pills", "birth control pill", "the pill", "birth control", "oral contraceptives", "hormonal contraceptives", "contraceptives", "contraception"],
  ["vaping", "vape", "vapes", "e-cigarettes", "e-cigarette", "electronic cigarettes", "electronic cigarette"], ["weed", "marijuana", "cannabis"], ["nicotine gum", "nicotine replacement therapy"],
  ["antacids", "proton pump inhibitors", "omeprazole"], ["deodorant", "antiperspirant", "antiperspirants"], ["essential oils", "aromatherapy"],
  ["baking soda", "sodium bicarbonate"], ["epsom salt", "magnesium sulfate"], ["pacifier", "pacifiers", "dummy"], ["face mask", "face masks", "masks", "mask", "respirators"],
  // Conditions and symptoms.
  ["gum disease", "periodontitis", "periodontal disease", "gingivitis"], ["tooth decay", "dental caries", "caries", "cavities"], ["bad breath", "halitosis"], ["canker sores", "aphthous stomatitis"], ["cold sores", "herpes labialis"],
  ["heartburn", "acid reflux", "gastroesophageal reflux"], ["upset stomach", "nausea", "dyspepsia", "vomiting"], ["morning sickness", "nausea", "vomiting of pregnancy"], ["constipation"], ["bloating", "flatulence", "abdominal distension"], ["diarrhea", "gastroenteritis"],
  ["high blood sugar", "hyperglycemia"], ["high blood pressure", "hypertension"], ["blood clots", "blood clot", "thrombosis", "venous thromboembolism"], ["blocked arteries", "clogged arteries", "atherosclerosis"],
  ["hair loss", "balding", "alopecia"], ["dandruff", "seborrheic dermatitis"], ["eczema", "atopic dermatitis"], ["hives", "urticaria"], ["stretch marks", "striae distensae"], ["athletes foot", "tinea pedis"], ["scars", "cicatrix"],
  ["hay fever", "allergic rhinitis", "seasonal allergies"], ["stuffy nose", "nasal congestion"], ["sore throat", "pharyngitis"], ["pink eye", "conjunctivitis"], ["ear infection", "ear infections", "otitis media"], ["bladder infection", "bladder infections", "urinary tract infection", "urinary tract infections", "cystitis"], ["yeast infection", "yeast infections", "candidiasis"], ["stomach ulcers", "ulcers", "peptic ulcer"],
  ["tiredness", "fatigue", "exhaustion"], ["period pain", "period cramps", "menstrual cramps", "dysmenorrhea"], ["hot flashes", "hot flushes", "vasomotor symptoms"], ["memory loss", "dementia", "cognitive decline", "alzheimer disease"], ["migraines", "migraine", "headache"],
  ["shin splints", "medial tibial stress syndrome"], ["knee pain", "knee osteoarthritis"], ["bad posture", "posture"], ["snoring", "sleep apnea"], ["sudden infant death", "sids", "crib death"], ["getting pregnant", "fertility", "conception"], ["miscarriage", "spontaneous abortion"],
  ["bruises", "contusions"], ["hangover", "hangovers", "alcohol-induced headache"], ["stress", "psychological stress"], ["being happy", "happiness", "well-being"], ["mental health", "depression", "well-being"],
  // Parts of the body.
  ["kidneys", "kidney", "renal", "kidney function"], ["liver", "hepatic"], ["lungs", "lung", "pulmonary"], ["brain", "cerebral"], ["cancer", "neoplasms", "carcinoma", "tumor"],
  ["artificial crowns", "artificial crown", "dental crowns", "dental crown", "porcelain crowns", "crowns", "ceramic crowns", "dental ceramics", "dental restorations"], ["dental fillings", "fillings", "composite resin", "composite resins"], ["natural teeth", "natural enamel", "teeth", "tooth", "enamel"],
  // Habits.
  ["sitting", "sedentary", "sitting time", "sedentary behavior"], ["standing desks", "standing desk", "sit-stand", "standing"], ["jogging", "running"], ["working out", "exercise", "physical activity"], ["naps", "nap", "napping"], ["quit smoking", "quitting smoking", "stop smoking", "smoking cessation"],
  ["burn calories", "burns calories", "more calories", "energy expenditure"], ["junk food", "fast food"], ["fizzy water", "sparkling water", "carbonated water", "carbonated beverages"], ["diet soda", "artificially sweetened beverages"], ["msg", "monosodium glutamate"], ["seed oils", "vegetable oils", "linoleic acid"], ["nuts", "nut consumption", "tree nuts"],
  ["low-carb diets", "low-carb diet", "low-carb", "low-carbohydrate diet", "low-carbohydrate", "ketogenic diet"], ["low-fat diets", "low-fat diet", "low-fat"], ["keto diet", "keto", "ketogenic diet"], ["shortens your life", "shorten your life", "take years off your life", "mortality"],
  // Common health words, so two-word names stay together and find what papers call them.
  ["skin cancer", "skin cancers", "melanoma", "squamous cell carcinoma"],
  ["colon cancer", "bowel cancer", "colorectal cancer", "colorectal neoplasms"],
  ["brain cancer", "brain tumor", "brain tumors", "glioma", "meningioma"],
  ["cell phones", "cell phone", "cellphones", "mobile phone", "mobile phones", "cellular phone"],
  ["weight gain", "gain weight", "gaining weight", "body weight", "obesity"],
  ["wrinkles", "wrinkle", "skin aging", "skin elasticity"],
  ["hair growth", "hair grow", "hair regrowth"],
  ["muscle cramps", "muscle cramp", "cramps", "cramping"],
  ["muscle soreness", "delayed onset muscle soreness", "sore muscles"],
  ["stomach pain", "stomach ache", "abdominal pain", "stomach aches"],
  ["back pain", "low back pain", "backache"],
  ["sugary drinks", "sugary drink", "sugar-sweetened beverages", "soft drinks"],
  ["flu shots", "flu shot", "flu vaccine", "influenza vaccine", "influenza vaccination", "influenza vaccines"],
  ["ice baths", "ice bath", "cold plunges", "cold plunge", "cold water immersion", "cold-water immersion"],
  ["salt", "sodium"], ["tap water", "drinking water", "water fluoridation"],
  ["social media"], ["video games", "video game", "gaming"], ["screen time", "screen use", "electronic devices"],
  ["air pollution", "air pollutants", "particulate matter"], ["saturated fat", "saturated fats", "saturated fatty acids"],
  ["ultra-processed food", "ultra-processed foods", "ultra-processed"], ["gluten-free diet", "gluten-free diets", "gluten-free"],
  ["raw milk", "unpasteurized milk", "unpasteurised milk"], ["rice water"], ["tai chi", "tai ji"], ["castor oil"], ["celery juice", "celery"],
  ["immune system", "immune function", "immunity", "immune response"], ["sunscreen", "sunscreens", "sun protection"],
  ["smoking", "tobacco", "cigarette", "cigarettes"], ["smokers", "smoking"],
  ["moderate drinking", "alcohol consumption", "alcohol intake", "drinking alcohol"], ["alcohol", "alcoholic"],
  ["paying attention", "pay attention", "attention", "vigilance", "cognitive performance"],
  ["not sleeping enough", "lack of sleep", "bad sleep", "poor sleep", "sleep deprivation", "sleep restriction", "short sleep"],
  ["arthritis", "osteoarthritis", "rheumatoid arthritis"], ["insulin resistance"], ["bone density", "bone mineral density"], ["high cholesterol", "ldl cholesterol", "hypercholesterolemia"],
  ["handwashing", "hand washing", "hand-washing", "washing your hands", "hand hygiene"],
  ["fall asleep faster", "falling asleep faster", "fall asleep", "falling asleep", "sleep onset", "sleep latency", "insomnia", "sleep disorders"],
  ["bike helmet", "bike helmets", "bicycle helmet", "bicycle helmets", "cycle helmet", "helmet"],
  ["head injury", "head injuries", "brain injury", "brain injuries", "concussion"],
  ["hpv vaccine", "hpv vaccines", "hpv vaccination", "human papillomavirus vaccine", "human papillomavirus vaccination"],
  ["mmr vaccine", "mmr vaccination", "measles vaccination", "measles vaccine", "measles-mumps-rubella", "vaccines"],
  ["vaccine", "vaccines", "vaccination", "immunization", "immunisation"],
  ["outdoors", "outdoor", "outside"],
  ["infancy", "infants", "infant", "babies", "early life"], ["babies", "infants", "infant", "newborn", "infancy"],
  ["folic acid", "folate"],
  ["neural tube defects", "neural tube defect", "spina bifida", "birth defects", "congenital abnormalities"],
  ["before pregnancy", "periconceptional", "preconception"],
  ["omega-3", "omega-3 fatty acids", "fish oil", "n-3 fatty acids"],
  ["coconut water"],
  ["muscle memory"],
  ["breast cancer"],
  ["green tea"], ["black tea"], ["apple cider vinegar"], ["red meat"], ["processed meat"], ["blue light"], ["dark chocolate", "cocoa", "cacao"],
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
  "protect protects avoid cure cures cured help helps risk risks supplements supplement lead leads less more spending time enough harder gets get rid give gives draw out far other any one everyone together because people back faster worsens worsen melts erase erases destroys ruins calm calms soothe soothes relieve relieves first low-dose always never state mind treat treats treated directly automatically dramatically permanently " +
  "build builds building built grow grows growing strengthen strengthens weaken weakens weakened shorten shortens lengthen extend extends slow slows trigger triggers fight fights block blocks kill kills " +
  "but either human humans natural naturally treating treatment curing wiping using avoiding adding cutting doing going having " +
  "fix fixes ease eases settle settles keep keeps turn turns wears wore worn ward wards off away down over speed speeds burn burns quit quits great terrible huge serious severe longer shorter " +
  "caused clear body your remove removes bags bag").split(" "));

// "Vitamin D" is one idea. Without this the "D" is lost and vitamin C papers come up.
const VITAMIN = / (vitamins? (?:[a-k]|b-?\d{1,2}|d3|k2)) /;
const VITAMIN_NAMES: Record<string, string[]> = { c: ["ascorbic acid"], d: ["cholecalciferol", "25-hydroxyvitamin d"], e: ["tocopherol"], b12: ["cobalamin"], a: ["retinol"] };

// American and British spellings. PubMed's title and abstract search takes each as a different word.
const SPELLINGS: [RegExp, string][] = [
  [/diarrhea/, "diarrhoea"], [/\bfiber/, "fibre"], [/color/, "colour"], [/behavior/, "behaviour"], [/tumor/, "tumour"], [/anemia/, "anaemia"], [/anemic/, "anaemic"],
  [/estrogen/, "oestrogen"], [/pediatric/, "paediatric"], [/esophag/, "oesophag"], [/edema/, "oedema"], [/celiac/, "coeliac"], [/fetal/, "foetal"], [/leukemia/, "leukaemia"], [/aging\b/, "ageing"],
];
/** One for many and many for one, where it's plain how: "peanuts", "allergy". Otherwise the word itself. */
const ONE_FORM = /^(vitamin|teeth|tooth|feet|men|women|children|mice|bacteria|colds|older|younger|early|broken|sleep|water|health|blood|life|loss|diabetes|sitting|standing|running)\b|(ed|er|en|ly|ic|al|ous|ive|ity|ness|therapy)$/;
const otherNumber = (w: string) => w.length < 4 || ONE_FORM.test(w) || /ing$|[^a-z]$|[suio]s$/.test(w) ? w
  : /ies$/.test(w) ? `${w.slice(0, -3)}y` : /s$/.test(w) ? w.slice(0, -1) : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
/** The same names, each in both spellings, a hyphenated name without its hyphen, and the claim's own word
 *  as one and as many ("peanuts", "peanut"): PubMed takes each exactly as written. Pure. */
export const withSpellings = (names: string[]): string[] => [...new Set([
  names[0], otherNumber(names[0]), ...names.slice(1),
].flatMap((n) => {
  const both = [n, ...SPELLINGS.flatMap(([us, uk]) => (us.test(n) && !n.includes(uk) ? [n.replace(us, uk)] : n.includes(uk) ? [n.replace(uk, us.source.replace(/\\b/g, ""))] : []))];
  return both.flatMap((x) => (x.includes("-") ? [x, x.replaceAll("-", " ")] : [x]));
}))];

const NOT_A_KIND = new Set(["and", "the", "for", "your", "with", "from", "cause", "causes", "chronic", "all", "some", "new"]);
const KIND_OF = / ([a-z]+) (cancer|cancers|disease|diseases|pain|allergy|allergies|infection|infections|deficiency|surgery)(?= )/g;

/** What PubMed's own vocabulary (MeSH) adds to a claim's ideas. */
export type Vocabulary = {
  /** The ideas, each with its subject heading added when PubMed has one ("tiredness": "fatigue"). */
  ideas: string[][];
  /** The headings alone, by idea. */
  headings: string[][];
  /** A wider name for an idea: "chocolate" for "dark chocolate". Enough for background, never for a test of the claim. */
  wider: string[][];
  /** Ideas that are one everyday word PubMed has no heading for ("skipping"), or that come after a
   *  comparison or a reason ("as much as smoking"). A paper may leave them out
   *  and still be background. Never all of them: at least two ideas always stay. */
  loose: number[];
};
// Headings PubMed gives an everyday word in a sense health claims don't mean ("strength training" is not schooling).
const WRONG_SENSE = new Set(["education", "affect", "men", "persons", "work", "nature", "running", "walking", "death", "awareness", "comprehension", "methods"]);
/** Where a claim turns to a comparison, a reason or a way it works. The ideas after it are extras. */
const EXTRA = / (as much as|as well as|as bad as|better than|more than|worse than|because|by) /;
/** Pure. found: what PubMed answered (pubmed.ts subjectHeadings), or null when it didn't. */
export function withHeadings(ideas: string[][], found: { from: string; headings: string[] }[] | null, claim = ""): Vocabulary {
  const said = flat(claim), turn = said.search(EXTRA);
  const headings: string[][] = [], wider: string[][] = [], loose: number[] = [];
  const same = (a: string, b: string) => a === b || otherNumber(a) === b || a === otherNumber(b);
  ideas.forEach((names, i) => {
    const words = names[0].split(/[ -]/);
    headings[i] = (found ?? []).filter((f) => same(f.from, names[0])).flatMap((f) => f.headings).filter((h) => !WRONG_SENSE.has(h) || h === names[0]).slice(0, 2);
    wider[i] = headings[i].length || words.length < 2 ? [] : (found ?? []).filter((f) => same(f.from, words.at(-1)!) && f.from.length > 3).flatMap((f) => f.headings).slice(0, 1);
    // One or two names: no line of its own in SAME_IDEA, only the word and its plural.
    const at = said.indexOf(` ${names[0]} `);
    if ((found && words.length === 1 && !headings[i].length && names.length <= 2) || (turn > 0 && at > turn)) loose.push(i);
  });
  return {
    headings, wider, loose: ideas.length - loose.length >= 2 ? loose : [],
    ideas: ideas.map((names, i) => [...new Set([...names, ...headings[i]])]),
  };
}

const MAX_IDEAS = 4;
const flat = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9-]+/g, " ").trim()} `;

// Damage to teeth is measured in ways that mean nothing for a kidney or an eye.
const TEETH = /\b(teeth|tooth|dental|enamel|gums?|toothpaste)\b/i, TEETH_ONLY = new Set(["erosion", "microhardness", "roughness", "demineralization"]);
/** The ideas in a claim, each as the names to search for, the claim's own word first. Pure. */
export function claimIdeas(claim: string): string[][] {
  const teeth = TEETH.test(claim);
  return plainIdeas(claim).map((names) => withSpellings(teeth ? names : names.filter((n, i) => i === 0 || !TEETH_ONLY.has(n))));
}

function plainIdeas(claim: string): string[][] {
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
  // "Kidney disease" and "nut allergy" are one idea each, not two.
  for (const m of [...left.matchAll(KIND_OF)]) {
    if (WORDING.has(m[1]) || m[1].length < 3 || NOT_A_KIND.has(m[1])) continue;
    found.push({ at: m.index!, names: [`${m[1]} ${m[2]}`] });
    left = left.slice(0, m.index! + 1) + " ".repeat(m[0].trim().length) + left.slice(m.index! + 1 + m[0].trim().length);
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

// "In cancer survivors" is about patients. "The risk of cancer" and "prevention of dementia" are about everyone.
const PATIENTS = [
  new RegExp(`\\b(in|among|during|after|undergoing|following|(patients|people|adults|children|women|men|individuals|persons|survivors) (with|of|on|on the)) ([\\w-]+ ){0,3}${PATIENT_GROUP.source}`, "i"),
  new RegExp(`${PATIENT_GROUP.source} (patients?|survivors?|units?|recipients?)\\b`, "i"),
];
/** True when a study's title names a patient group the claim says nothing about. Pure. */
export const otherPatients = (title: string, claim: string) => !PATIENT_GROUP.test(claim) && PATIENTS.some((re) => re.test(title));

// Lab tests of man-made dental and medical materials say little about people's own bodies.
const MATERIAL = /\b(dental materials|peek|pekk|polyether\w*|composites?|resins?|ceramics?|zirconia|dentures?|veneers?|brackets?|aligners?|acrylic|3d-printed|cad.?cam|glass ionomers?|restorative materials?|elastomer\w*|porcelain)\b/i;
/** True when a study's title is about a man-made material the claim doesn't mention. Pure. */
export const madeMaterial = (title: string, claim: string) => MATERIAL.test(title) && !MATERIAL.test(claim) && !/\b(crowns?|fillings?|implants?|false teeth)\b/i.test(claim);

// What people believe or say about a thing isn't a test of it.
const ATTITUDES = /\b(hesitan\w*|refus\w*|beliefs?|attitudes?|perceptions?|misinformation|parental knowledge|parenting practices|knowledge,? attitudes?)\b/i;
/** True when a study's title is about opinions of a thing, and the claim isn't. Pure. */
export const aboutAttitudes = (title: string, claim: string) => ATTITUDES.test(title) && !ATTITUDES.test(claim);

// Other things that share a word with something claims are about: an enzyme, an iron drip, a rare tumor.
const OTHER_THINGS = / (creatine (kinase|phosphokinase|phosphate)|iron sucrose|sugar tumou?rs?|cold (agglutinin|ischemia|ischaemia)|(caffeine|creatinine) clearance)(?= )/g;
/** Which of the claim's ideas a text names, by position. Pure. */
export const ideasNamed = (text: string, ideas: string[][]): number[] => {
  const t = flat(text).replace(OTHER_THINGS, " ");
  return ideas.flatMap((names, i) => (names.some((n) => t.includes(` ${n.toLowerCase().replace(/s$/, "")}`)) ? [i] : []));
};

/** How many reviews, guidelines and trials PubMed has on a claim. One free request, no AI. */
export async function countGoodStudies(claim: string, search: (term: string, retmax: number) => Promise<{ count: number }>): Promise<number> {
  const ideas = claimIdeas(claim);
  if (ideas.length < 2) return 0;
  return (await search(ideasTerm(ideas, `(${FILTERS.reviews} OR ${FILTERS.trials})`), 1)).count;
}
