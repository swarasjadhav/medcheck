// The topics people browse by. They're worked out on the device from each claim's own words, so a newly
// approved claim lands in the right place without anyone filing it. A claim can be in two topics.
// `match` is tested on the claim, and on the other ways people word it only when that finds nothing.
export const CATEGORIES = [
  { id: "food", label: "Food and eating", match: /\b(eat\w*|ate|foods?|meals?|breakfast|diets?|fasting|sugar|sugary|sweeten\w*|eggs?|meat|organic|carrots?|gluten|carbs?|carbohydrates?|salt|protein|fiber|fats|chocolate|spicy|garlic|honey|soup|butter|fruits?|vegetables?|vegetarian|vegan)\b/i },
  { id: "drinks", label: "Drinks", match: /\b(drinks?|drinking|water|coffee|caffeine|soda|teas?|juices?|alcohol|milk|wine)\b/i },
  { id: "vitamins", label: "Vitamins and remedies", match: /\b(vitamins?|multivitamins?|supplements?|probiotics?|herbal|natural|detox\w*|cleanses?|creatine|collagen|melatonin|zinc|omega|turmeric|ginger|echinacea|elderberry|biotin|remed(y|ies))\b/i },
  { id: "medicine", label: "Medicines and vaccines", match: /\b(vaccin\w*|mmr|flu shot|antibiotics?|medicines?|medications?|painkillers?|ibuprofen|aspirin|autism)\b/i },
  { id: "colds", label: "Colds, germs and immunity", match: /\b(colds|flu|common cold|a cold|immun\w*|sore throat|cold sores?|fevers?|virus\w*|respiratory infections?|masks?|coughs?|germs|soap|washing your hands|mono|mononucleosis|allerg\w*)\b/i },
  { id: "eyes", label: "Eyes and vision", match: /\b(eyes?|eyesight|vision|nearsighted\w*|blue light|screens?|contact lenses|glasses to see)\b/i },
  { id: "fitness", label: "Exercise and fitness", match: /\b(exercis\w*|workouts?|physical activity|running|jogging|walking|steps a day|yoga|sports?|stretching|lifting weights|muscles?|creatine)\b/i },
  { id: "smoking", label: "Smoking and vaping", match: /\b(smok\w*|vap(e|es|ing)|cigarettes?|nicotine|tobacco|marijuana|cannabis)\b/i },
  { id: "sleep", label: "Sleep", match: /\b(sleep\w*|asleep|napp\w*|nightmares?|jet lag)\b/i },
  { id: "mind", label: "Mind and mood", match: /\b(mood|happier|happiness|depress\w*|anxiety|stress|hyperactiv\w*|behaviou?r|violent|brain\w*|memory|remember\w*|learning|smarter|iq|grades|problem-solving|focus|mental)\b/i },
  { id: "teeth", label: "Teeth and gums", match: /\b(teeth|tooth\w*|gum disease|gums|cavity|cavities|floss\w*|fluoride|mouthwash|braces|dentists?)\b/i },
  { id: "beauty", label: "Beauty, skin and hair", match: /\b(beauty|skin\w*|acne|eczema|pimples?|scars?|hair|nails?|whitens?|whitening|collagen|wrinkles?|sunscreens?|sunburn|tan|tanning|dandruff|botox|cosmetics?|makeup|cellulite)\b/i },
  { id: "body", label: "Bones, heart and body", match: /\b(bones?|joints?|arthritis|knuckles?|knees|spin(e|al)|posture|back (pain|problems)|bruises?|concussions?|head injur(y|ies)|headaches?|hiccups?|hearing|ears|growth|height|weight|overweight|makes you fat|body fat|metabolism|ulcers?|stomach|nausea|kidneys?|heart|cancer|cholesterol|diabetes|blood (sugar|pressure)|urinary|gut|dehydrat\w*|body heat|sitting all day|standing desks?)\b/i },
];

// Claims whose words point to the wrong topic, such as tea tree oil under Drinks. The first topic is the
// main one, which the Feed shows on the claim's card.
const FILED = new Map(Object.entries({
  "chewing-sugar-free-gum-helps-prevent-cavities": ["teeth"],
  "diet-soda-increases-cravings-for-sweets": ["drinks"],
  "double-dipping-chips-spreads-germs": ["colds", "food"],
  "eye-exercises-can-fix-nearsightedness": ["eyes"],
  "fluoride-in-water-lowers-children-s-iq": ["teeth", "mind"],
  "fluoride-in-water-prevents-cavities": ["teeth"],
  "hot-drinks-help-a-sore-throat": ["colds", "drinks"],
  "muscle-turns-into-fat-when-you-stop-exercising": ["fitness", "body"],
  "rinsing-your-nose-with-salt-water-helps-a-cold": ["colds"],
  "sleeping-in-contact-lenses-can-cause-eye-infections": ["eyes"],
  "tea-tree-oil-helps-clear-acne": ["beauty"],
  "using-screens-before-bed-makes-it-harder-to-fall-asleep": ["sleep"],
  "walking-barefoot-improves-your-posture": ["body"],
  "walking-barefoot-on-grass-grounds-your-energy": ["body"],
  "you-should-not-exercise-immediately-after-eating": ["fitness", "food"],
  "you-should-rinse-your-mouth-after-eating-acidic-fruits": ["teeth", "food"],
}));

/** The ids of the topics a claim belongs to, main one first. */
export function categoriesOf(topic) {
  const filed = FILED.get(topic.id);
  if (filed) return filed;
  const matching = (words) => CATEGORIES.filter((c) => c.match.test(words)).map((c) => c.id);
  const found = matching(topic.claim);
  return found.length ? found : matching((topic.aliases || []).join(". "));
}

/** Topics that have at least one claim, each with its claims. */
export function groupByCategory(topics) {
  const groups = new Map(CATEGORIES.map((c) => [c.id, []]));
  for (const t of topics) for (const id of categoriesOf(t)) groups.get(id).push(t);
  return CATEGORIES.map((c) => ({ id: c.id, label: c.label, claims: groups.get(c.id) })).filter((c) => c.claims.length > 0);
}
