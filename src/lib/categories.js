// The topics people browse by. They're worked out on the device from each claim's own words, so a newly
// approved claim lands in the right place without anyone filing it. A claim can be in two topics.
// `match` is tested on the claim, and on the other ways people word it only when that finds nothing.
export const CATEGORIES = [
  { id: "food", label: "Food and eating", match: /\b(eat\w*|ate|foods?|meals?|breakfast|diets?|fasting|sugar|sweeten\w*|eggs?|meat|organic|carrots?|gluten|carbs?|salt|protein|chocolate|spicy|garlic|honey|fruits?|vegetables?)\b/i },
  { id: "drinks", label: "Drinks", match: /\b(drinks?|drinking|water|coffee|caffeine|soda|teas?|juices?|alcohol|milk|wine)\b/i },
  { id: "vitamins", label: "Vitamins and remedies", match: /\b(vitamins?|multivitamins?|supplements?|probiotics?|herbal|natural|detox\w*|cleanses?|creatine|collagen|melatonin|zinc|omega|turmeric|ginger|remed(y|ies))\b/i },
  { id: "colds", label: "Colds and immunity", match: /\b(colds|flu|common cold|a cold|immun\w*|sore throat|fevers?|virus\w*|infections?|masks?|coughs?|germs)\b/i },
  { id: "medicine", label: "Medicines and vaccines", match: /\b(vaccin\w*|mmr|antibiotics?|medicines?|medications?|painkillers?|ibuprofen|aspirin|autism)\b/i },
  { id: "eyes", label: "Eyes and vision", match: /\b(eyes?|eyesight|vision|nearsighted\w*|blue light|screens?|glasses to see)\b/i },
  { id: "mind", label: "Mind, mood and sleep", match: /\b(sleep\w*|mood|depression|anxiety|stress|hyperactiv\w*|brain|memory|focus|mental)\b/i },
  { id: "beauty", label: "Beauty, skin and hair", match: /\b(beauty|skin\w*|acne|pimples?|hair|nails?|teeth|whiten\w*|collagen|wrinkles?|sunscreens?|sunburn|tanning|dandruff|botox|cosmetics?|makeup|cellulite)\b/i },
  { id: "body", label: "Bones, heart and body", match: /\b(bones?|joints?|arthritis|knuckles?|growth|height|weight|metabolism|muscles?|ulcers?|stomach|heart|cancer|cholesterol|exercis\w*|gut|dehydrat\w*|body heat|sitting all day|ears)\b/i },
];

/** The ids of the topics a claim belongs to. */
export function categoriesOf(topic) {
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
