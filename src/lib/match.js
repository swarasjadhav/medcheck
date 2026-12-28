// Which of the claims we've rated answers a question. Plain code on the device: free, and no AI.
//
//   same: the question asks what the claim says. "Is chocolate bad for acne?" is "Eating chocolate causes acne".
//   near: the same subject, but not quite the same question: who it's about ("...in teens"), which way
//         it goes ("lowers" instead of "raises") or one detail ("cancer" for "colon cancer"). The page
//         must say so, because the rating isn't an answer to the exact question.
//
// Everything else is no match. A missed match costs a search of the research. A wrong one gives someone a
// rating for a different question, so any subject the claim doesn't mention rules it out.

// Several words that are one idea, and different words for the same idea. In order: earlier ones win.
const PHRASES = [
  [/\bvit(?:amin)?s? ([a-ek])\d*\b/g, " vitamin$1 "], [/\bascorbic acid\b/g, " vitaminc "],
  [/\bapple cider( vinegar)?\b|\bacv\b/g, " applecider "], [/\bgreen tea\b/g, " greentea "], [/\bdetox teas?\b/g, " detox "],
  [/\bred meats?\b/g, " redmeat "], [/\bprocessed meats?\b/g, " processedmeat "], [/\bdark chocolates?\b/g, " darkchocolate "],
  [/\bcoconut water\b/g, " coconutwater "], [/\bcranberry juice\b/g, " cranberry "], [/\borange juice\b/g, " orangejuice "],
  [/\b(sugary|sweetened) (drinks?|beverages?|sodas?)\b/g, " sugarydrink "], [/\bsports? drinks?\b/g, " sportsdrink "],
  [/\benergy drinks?\b/g, " energydrink "], [/\bdiet (soda|coke|pop)s?\b/g, " dietsoda "],
  [/\b(artificial )?sweeteners?\b/g, " sweetener "], [/\b(low|no) fat\b/g, " lowfat "], [/\bfat[- ]free\b/g, " lowfat "],
  [/\b(mmr|measles) (vaccines?|shots?|jabs?)\b/g, " vaccine "], [/\b(flu|influenza) (vaccines?|shots?|jabs?|vaccinations?)\b/g, " flushot "],
  [/\bcovid(19)?( 19)?\b|\bcoronavirus\b/g, " covid "], [/\bcold sores?\b/g, " coldsore "],
  [/^ (does|can|will|do|could)?( the| being)? ?cold (make|makes|get|gets|give|gives) /g, " coldweather "], [/\b(being|feeling|getting) cold\b/g, " coldweather "], [/\bin (your|my|the) (hands?|fingers?)\b/g, " "],
  [/\bcold (weather|temperatures?|air)\b/g, " coldweather "], [/\b(cold|ice) (plunges?|plunging|baths?|water immersion)\b/g, " coldplunge "],
  [/\bcold showers?\b/g, " coldshower "], [/\b(common|head) colds?\b/g, " cold "], [/\bsore throats?\b/g, " sorethroat "],
  [/\bblood pressure\b|\bhypertension\b/g, " bloodpressure "], [/\bblood (sugar|glucose)( levels?)?\b/g, " bloodsugar "], [/\bbody heat\b/g, " bodyheat "],
  [/\bback (pains?|aches?|problems?)\b|\bbackaches?\b|\b(hurt|hurts|ruin) (my|your|the) back\b/g, " backpain "],
  [/\bjoint pains?\b/g, " jointpain "], [/\bjet ?lag\b/g, " jetlag "],
  [/\bheart (disease|attack|problem|health)s?\b|\bcardiovascular (disease|health|risk)s?\b/g, " heart "],
  [/\b(urinary( tract)? infections?|utis?|bladder infections?)\b/g, " uti "], [/\bgum (disease|infection)s?\b|\bgingivitis\b|\bperiodontitis\b/g, " gumdisease "],
  [/\b(lose|losing|lost|loses|drop|shed) (some |more |the |your )?(weight|pounds|belly fat|fat)\b|\bweight ?loss\b|\bburns? (belly )?fat\b|\bslim(mer)?\b/g, " loseweight "],
  [/\b(gain|gaining|gained|gains|put on|putting on) (more |some )?(weight|pounds|fat)\b|\bweight ?gain\b|\b(make|makes|making|get|getting) (you |me |people |u )?(fat|fatter)\b|\bfattening\b/g, " gainweight "],
  [/\b(stunts?|stunted|stunting|slows?|stops?)( (your|my|the|a))?( (kids?|teens?|childs?|teenagers?))? (growth|height|growing)\b|\b(make|makes|keep|keeps) (you |me |teens |kids |people )?(shorter|short|from growing)\b/g, " stuntgrowth "],
  [/\bstop(s|ped)? smoking\b|\bquit(s|ting)? (smoking|cigarettes?)\b|\bgive up smoking\b/g, " quitsmoking "],
  [/\bimmune systems?\b|\bimmunity\b|\bimmune\b/g, " immune "], [/\bneck cracking\b|\bcrack(s|ing)? (your|my) neck\b/g, " neckcracking "],
  [/\b(crack|cracks|cracking|pop|pops|popping) (your |my |ur )?(knuckles?|fingers)\b|\bknuckle (cracking|popping)\b/g, " knuckle "],
  [/\b(nearsighted(ness)?|short ?sighted(ness)?|bad (eyesight|vision))\b/g, " myopia "], [/\bnight vision\b|\bsee(ing)? (better )?(in the dark|at night)\b/g, " nightvision "],
  [/\b(lift|lifts|lifting) weights?\b|\bweight ?lifting\b|\bweight training\b|\bstrength training\b/g, " weightlifting "],
  [/\bmouth tap(e|ing)\b|\b(tape|taping) (your|my)? ?mouth( shut)?\b/g, " mouthtape "], [/\btanning beds?\b|\bsun ?beds?\b/g, " tanningbed "], [/\bbase tans?\b/g, " basetan "],
  [/\b(writ(e|ing) (notes )?by hand|handwrit(ing|ten)( notes)?)\b/g, " handwriting "], [/\blow carbs?\b/g, " carbohydrate "],
  [/\bcut(ting)? back( on)?\b/g, " "], [/\bsitting (all|too much|a lot|for (long|hours))\b/g, " sitallday "],
  [/\bstanding desks?\b/g, " standingdesk "], [/\bsocial media\b|\binstagram\b|\btik ?tok\b/g, " socialmedia "], [/\bvideo ?games?\b|\bgaming\b/g, " videogame "],
  [/\bsecond ?hand\b/g, " secondhand "], [/\bphysical activity\b/g, " exercise "], [/\b(work|works|working) out\b|\bworkouts?\b/g, " exercise "],
  [/\bnight mode\b/g, " nightmode "], [/\bblue light\b/g, " bluelight "], [/\b(cell|smart|mobile) ?phones?\b/g, " phone "],
  [/\b(gray|grey)( hairs?)?\b|\bhairs? (to )?(go |turn )?(gray|grey)\b/g, " gray hair "], [/\bhair ?loss\b|\b(lose|losing) (your |my )?hair\b|\bbald(ness|ing)?\b/g, " hairloss "],
  [/\b(re)?grow(s|ing)?( (back|your|my|new|more|longer))* hair( back| growth)?\b|\bhair (re)?gro(w|ws|wth)( back)?\b/g, " growhair "],
  [/\bdark circles\b/g, " darkcircle "], [/\bsugar[- ]?free gum\b|\bchewing gum\b/g, " gum "], [/\bscreen ?time\b|\bscreens\b/g, " screen "],
  [/\b(late( at night)?|at night|before (bed|bedtime|sleep|sleeping)|bedtime)\b/g, " late "], [/\bsmok(e|es|ing) (marijuana|weed|pot|cannabis)\b/g, " marijuana "], [/\bbrain development\b/g, " brain "],
  [/\bfull moons?\b/g, " fullmoon "], [/\bschool start times?\b|\bstart(ing)? school later\b/g, " schoolstart "],
  [/\b(five|5) seconds?( rule)?\b/g, " 5second "],
];
const NUMBERS = { two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };

// Words that shape a sentence without saying what it's about. The direction ("raises", "prevents") is read
// before they are dropped.
const FILLER = new Set((
  "a an the is are was were be been being am do does did doing done can could will would should may might must has have had having " +
  "of to in on for with and or but if it its this that these those you your yours u ur my mine me i we us our they them their he she his her at by from as about into out up off over than then so too " +
  "very just really truly actually more most much many any some no not dont doesnt isnt arent cant wont never true false fact myth real there here " +
  "what why how when who which while during after before again because also only even still already " +
  "make makes made making get gets getting got give gives gave giving let lets keep keeps put go going goes come take takes taking taken use uses used using eat eats eating ate drink drinks drinking drank have wear wears wearing " +
  "spend spending time set thing things stuff people person someone everyone anyone body bodies every each day days daily night-time regularly regular often sometimes always lot lots " +
  "cause causes caused causing increase increases increased raise raises raised lower lowers lowered reduce reduces reduced prevent prevents prevented preventing prevention protect protects protection " +
  "help helps helped helping improve improves improved improvement boost boosts boosting cure cures cured treat treats treated treatment treatments remedy fight fights heal heals fix fixes stop stops " +
  "damage damages damaged damaging hurt hurts harm harms harmful ruin ruins ruined destroy destroys worsen worsens worse worst bad badly good better best great safe safely safer healthy healthier health healthful unhealthy dangerous danger " +
  "affect affects effect effects linked link links associated lead leads leading risk risks chance chances likely higher high low less extra too increased turn turns turned produce produces trigger triggers create creates " +
  "work works worked working need needs needed want important proven benefit benefits beneficial directly automatically dramatically permanently immediately successfully " +
  "supplement supplements pill pills powder syrup cream creams product products natural type types level levels amount problem problems issue issues symptoms severe serious faster quickly long short term way ways part feel feeling " +
  "putting change changes cut cutting harder fall falls all harmless aerosol peoples ok okay normal cup glass glasses tell say says said heard think know get rid clear clears clearer cleaner ease eases calm calms relieve relieves soothe soothes help you your own").split(" "));

// The same idea in another word, after the ending is trimmed.
const SAME = {
  child: "kid", children: "kid", toddler: "kid", teenager: "teen", teenage: "teen", adolescent: "teen", adolescence: "teen", youth: "teen",
  infant: "baby", newborn: "baby", pregnancy: "pregnant", breastfeeding: "pregnant", woman: "women", female: "women", man: "men", male: "men", elderly: "older", senior: "older",
  hyperactive: "hyper", hyperactivity: "hyper", pimple: "acne", zit: "acne", breakout: "acne", eyesight: "eye", vision: "eye", sight: "eye",
  violence: "violent", aggressive: "violent", aggression: "violent", weed: "marijuana", cannabi: "marijuana", cannabis: "marijuana", pot: "marijuana",
  smoke: "smok", cigarette: "smok", smoking: "smok", smoker: "smok", vape: "vap", ecigarette: "vap", ecig: "vap", vaping: "vap",
  depressed: "depression", depressive: "depression", anxiou: "anxiety", anxious: "anxiety", stressed: "stress", influenza: "flu", workout: "exercise", exercising: "exercise", gym: "exercise",
  jogging: "run", running: "run", tooth: "teeth", cavitie: "cavity", dairy: "milk", autistic: "autism", vaccination: "vaccine", immunization: "vaccine", shot: "vaccine", jab: "vaccine",
  allergie: "allergy", focu: "focus", concentrate: "focus", concentration: "focus", study: "focus", studying: "focus", television: "tv", dream: "nightmare", bugs: "germ", bacteria: "germ",
  meditate: "meditation", meditating: "meditation", mindfulness: "meditation", mindful: "meditation", sleeping: "sleep", asleep: "sleep", napping: "nap", salty: "salt", sodium: "salt", sunblock: "sunscreen", spf: "sunscreen",
  wrinkly: "wrinkle", brainpower: "brain", smarter: "smart", intelligence: "smart", intelligent: "smart", curcumin: "turmeric", rogaine: "minoxidil", retinol: "retinoid",
  diabetic: "diabetes", cancerou: "cancer", mono: "mononucleosis", oat: "fiber", fibre: "fiber", happier: "mood", happy: "mood", dehydrated: "dehydrate", dehydration: "dehydrate", dehydrating: "dehydrate",
  hydrating: "hydrate", hydration: "hydrate", stretching: "stretch", injurie: "injury", contagiou: "spread", contagious: "spread", qtip: "cottonswab", taping: "tape", carb: "carbohydrate", fasting: "fast", vegan: "vegetarian",
  wine: "alcohol", beer: "alcohol", booze: "alcohol", headphone: "earbud", airpod: "earbud", illness: "sick", carbs: "carbohydrate", sweet: "sugar", candy: "sugar", outside: "outdoor", outdoors: "outdoor", craving: "crave", journal: "journaling",
};
// Common words that only narrow or decorate a claim we've rated. Missing or extra, they don't change the question.
const SMALL = new Set("diet food intake level common human body daily regular general current overall specific natural adult stomach tract powder juice oil soup minute consumption exposure plain".split(" "));
// Groups of people. A rating for one group isn't an answer for another.
const WHO = new Set("kid teen baby pregnant women men older athlete adult".split(" "));
// For these the usual answer can be unsafe (honey is unsafe for babies), so no general rating is shown.
const ASK_FIRST = ["baby", "pregnant"];

function stem(w) {
  if (/^\d/.test(w)) return w;
  if (w.length > 4 && /ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && /(sses|shes|ches|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 5 && /[^aeiou]ing$|[aeiou]{2}ing$/.test(w)) return w.slice(0, -3).replace(/([^lsz])\1$/, "$1");
  if (w.length > 3 && /[^su]s$/.test(w) && !/(is|as)$/.test(w)) return w.slice(0, -1);
  return w;
}

const UP = /\b(causes?|caused|causing|raises?|raised|raising|increases?|increased|increasing|worsens?|worse|damages?|damaging|hurts?|harms?|harmful|ruins?|destroys?|triggers?|bad|unhealthy|dangerous|give|gives|gave|giving|makes? \w+ worse|higher)\b/;
const DOWN = /\b(prevents?|prevented|preventing|prevention|lowers?|lowering|reduces?|reducing|cures?|curing|treats?|treating|heals?|helps?|helping|fix|fixes|improves?|improving|good|stops?|protects?|fights?|clears?|eases?|calms?|relieves?|less|boosts?)\b/;
// Keeping something away and making it better are different claims about the same thing.
const PREVENTS = /\bprevent\w*\b/, CURES = /\b(cures?|cured|curing|treats?|treating|treatment|remedy|get(ting)? (over|rid)|heals?|shortens?|faster)\b/;
const NOT = /\b(not|never|no|cannot|without|(do|does|did|is|are|was|were|ca|wo|would|should|could|has|have)nt)\b/;

const plain = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** What a sentence is about: its ideas in order, who it's about, and which way it says things go. */
function read(text) {
  let t = ` ${String(text || "").toLowerCase().normalize("NFKC").replace(/['’]/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/%/g, " percent ").replace(/\bq[- ]?tips?\b|\bcotton swabs?\b/g, " cottonswab ").replace(/[^a-z0-9]+/g, " ")} `;
  const aim = PREVENTS.test(t) ? "prevent" : CURES.test(t) ? "cure" : "", up = UP.test(t), down = DOWN.test(t), negative = NOT.test(t);
  // "Than" makes the order matter: "vaping is safer than smoking" isn't "smoking is safer than vaping".
  const compares = /\b(than|vs|versus|better|safer)\b/.test(t) && /\b(than|vs|versus)\b/.test(t);
  for (const [from, to] of PHRASES) t = t.replace(from, to);
  const words = t.trim().split(/\s+/).map((w) => NUMBERS[w] || w).filter((w) => w && !FILLER.has(w) && (w.length > 1 || /\d/.test(w)))
    .map((w) => { const s = stem(w); return Object.hasOwn(SAME, w) ? SAME[w] : Object.hasOwn(SAME, s) ? SAME[s] : s; });
  const about = [...new Set(words.filter((w) => !WHO.has(w)))];
  return { text: plain(text), about, who: new Set(words.filter((w) => WHO.has(w))), way: up === down ? 0 : up ? 1 : -1, aim, negative, compares, linked: /\b(by|from|with|for|after|when|if)\b/.test(t) };
}

/** same, near or null for one wording of a claim. */
function compare(q, p, claim, common) {
  // Word for word the claim, or another wording saved with it.
  if (q.text === p.text) return p === claim || p.about.length > 1 ? "same" : "near";
  const extra = q.about.filter((w) => !p.about.includes(w) && !SMALL.has(w));
  const missing = p.about.filter((w) => !q.about.includes(w) && !SMALL.has(w));
  const shared = q.about.filter((w) => p.about.includes(w));
  if (extra.length || !shared.length) return null;
  if (ASK_FIRST.some((w) => q.who.has(w) && !claim.who.has(w))) return null;
  // One detail of the claim may be missing from the question, when two others are there.
  if (missing.length > 1 || (missing.length && shared.length < 2)) return null;
  let near = missing.length > 0;
  // One idea alone ("is collagen good for you") is a subject, not a whole question. It only counts when one
  // claim is about it: "acne" could be any of ten.
  if (shared.length < 2 && !(q.who.size && claim.about.length === 1)) {
    if ([...q.who].some((w) => !claim.who.has(w)) || common.has(shared[0]) || (claim.about[0] !== shared[0] && p.about.length > 1)) return null;
    if (claim.about.length > 1) near = true;
  }
  if (q.who.size !== claim.who.size || [...q.who].some((w) => !claim.who.has(w))) near = true;
  // An "other wording" that shares nothing with the claim itself is only a pointer to it.
  if (p !== claim && !q.about.some((w) => claim.about.includes(w))) near = true;
  const way = p.way || claim.way;
  // Losing weight is itself a direction, so "causes" and "helps" say the same thing about it.
  if (q.way && way && q.way !== way && !shared.includes("loseweight")) near = true;
  if (q.aim && claim.aim && q.aim !== claim.aim) near = true;
  if (q.negative !== claim.negative && q.negative !== p.negative) near = true;
  const order = shared.length > 1 && p.about.indexOf(shared[0]) > p.about.indexOf(shared[1]);
  if (order && (q.compares ? p.compares : !q.linked)) near = true;
  return near ? "near" : "same";
}

let cached = { topics: null, index: null };
function indexOf(topics) {
  if (cached.topics !== topics) {
    const rows = topics.map((topic) => ({ topic, phrases: [topic.claim, ...(topic.aliases || [])].map(read) }));
    const seen = new Set(), common = new Set();
    for (const { phrases } of rows) for (const w of new Set(phrases.flatMap((p) => p.about))) (seen.has(w) ? common : seen).add(w);
    cached = { topics, index: { rows, common } };
  }
  return cached.index;
}

/** The claims that answer the question, best first: [{ topic, match: "same" | "near" }]. */
export function matchClaims(topics, question, max = 2) {
  const q = read(question);
  if (!q.text) return [];
  const found = [], index = indexOf(topics || []);
  for (const { topic, phrases } of index.rows) {
    const claim = phrases[0];
    let best = null, score = 0;
    for (const p of phrases) {
      const match = compare(q, p, claim, index.common);
      if (!match) continue;
      const s = (match === "same" ? 10 : 0) + q.about.filter((w) => p.about.includes(w)).length + (q.way && q.way === (p.way || claim.way) ? 0.5 : 0) + (p === claim ? 0.2 : 0);
      if (s > score) { best = match; score = s; }
    }
    if (best) found.push({ topic, match: best, score });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, max).map(({ topic, match }) => ({ topic, match }));
}

/** The one claim to show as the answer, or null. */
export const answerFor = (topics, question) => matchClaims(topics, question, 1)[0] ?? null;
