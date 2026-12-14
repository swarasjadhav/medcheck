/**
 * topics-data.js: FINAL 20 curated topics
 * Same content as the planning version, just using `export` instead of
 * `module.exports` since Vite/React projects use ES modules.
 *
 * Fields for each claim:
 *   id           lowercase-with-dashes; becomes the link, e.g. /claim/vitamin-c-colds.
 *                Never change an id after launch, or shared links break.
 *   claim        the claim as people say it
 *   aliases      other ways people search for it (used by Fact Check search)
 *   verdict      "strong" | "limited" | "unclear" | "contradicts"
 *   short        one-line answer shown in the feed
 *   explanation, limitations, wouldChange   the evidence page text
 *   caution      optional safety warning
 *   reviewedOn   optional "YYYY-MM-DD" date of the last full review (shown on the page)
 *   sources      [{ title, publisher, year, url, type?, finding? }]
 *                type is optional, e.g. "Meta-analysis", "Randomized trial", "Cohort study"
 *                finding is optional: "supports" | "against" | "mixed", what that source found
 *                compared with the claim as written. Only set it after someone has read the source.
 *   corrections  optional [{ changedOn: "YYYY-MM-DD", oldVerdict?, newVerdict?, note }]
 *                every real change to the rating or the facts, newest first. Shown on the page
 *                and on How we rate evidence. Never delete one: that's the public record.
 */

export const TOPICS = [
  // ---------- STRONG (2) ----------
  {
    id: "exercise-depression",
    claim: "Exercise helps treat depression",
    aliases: ["working out helps depression", "exercise mental health", "running improves mood", "yoga for depression", "workouts and depression"],
    verdict: "strong",
    short: "Yes. Multiple RCTs show real, measurable benefit.",
    explanation:
      "A 2024 meta-analysis of randomized controlled trials found exercise meaningfully reduces depressive symptoms. Walking/jogging, yoga, and strength training showed the strongest effects, with more intense exercise generally producing a bigger effect.",
    limitations: "The result is an average across many trials that used different types and amounts of exercise.",
    wouldChange: "Large trials showing no benefit, or showing the benefit doesn't hold for a specific group.",
    sources: [
      { title: "Exercise for depression: meta-analysis of RCTs", publisher: "BMJ", year: 2024, url: "https://doi.org/10.1136/bmj-2023-075847" },
    ],
  },
  {
    id: "outdoor-time-myopia",
    claim: "Spending time outdoors reduces nearsightedness in kids",
    aliases: ["going outside helps eyesight", "sunlight and nearsighted kids", "myopia in children", "kids need glasses less if outside"],
    verdict: "strong",
    short: "A well-designed, large trial found a real, meaningful effect.",
    explanation:
      "A randomized trial in China gave kids an extra 40 minutes outside at school each day. After 3 years, about 30% developed myopia versus nearly 40% in the control group, a meaningful, measured difference from a well-controlled trial.",
    limitations: "This comes from one trial, run in schools in China.",
    wouldChange: "Trials in other countries finding a smaller effect or none.",
    sources: [
      { title: "Outdoor time and myopia incidence in children", publisher: "JAMA", year: 2015, url: "https://jamanetwork.com/journals/jama/article-abstract/2441261" },
    ],
  },

  // ---------- LIMITED (3, plus vitamin C, now Contradicts) ----------
  {
    id: "vitamin-c-colds",
    claim: "Vitamin C prevents the common cold",
    aliases: ["vitamin c keeps you from getting sick", "orange juice for a cold", "emergen-c", "vitamin c immune system"],
    // The team changed this from Limited to Contradicts on Dec 13, 2026: large reviews of trials find
    // regular vitamin C doesn't meaningfully prevent colds in the general population.
    verdict: "contradicts",
    short: "No. It doesn't prevent colds for most people, though it may modestly shorten them.",
    explanation:
      "For most people, regular vitamin C doesn't reduce how often they catch a cold. A Cochrane review of over 11,000 people found it modestly shortens cold duration (8% in adults, 14% in children). It may help prevent colds specifically in people under heavy physical stress, like marathon runners.",
    limitations: "This rating is about preventing colds in most people. The shortening effect was modest, and the prevention benefit appeared only in people under heavy physical stress.",
    wouldChange: "Large new trials showing vitamin C reduces how often ordinary people catch colds.",
    sources: [
      { title: "Vitamin C for preventing and treating the common cold", publisher: "Cochrane Database of Systematic Reviews", year: 2013, url: "https://pubmed.ncbi.nlm.nih.gov/23440782/" },
    ],
    corrections: [
      {
        changedOn: "2026-12-13",
        oldVerdict: "limited",
        newVerdict: "contradicts",
        note: "Large reviews of trials find regular vitamin C doesn't meaningfully prevent colds for most people.",
      },
    ],
  },
  {
    id: "multivitamins-disease",
    claim: "Multivitamins prevent heart disease and cancer in healthy adults",
    aliases: ["daily vitamins", "do multivitamins work", "multivitamin cancer", "multivitamin heart health", "supplements prevent disease"],
    verdict: "limited",
    short: "Major reviews find no meaningful protective effect for most healthy adults.",
    explanation:
      "A USPSTF-commissioned review of 84 RCTs and 6 cohort studies found most vitamin/mineral supplements provide no clinically important protection against cardiovascular disease, cancer, or death in healthy adults without a diagnosed deficiency, with a possible small exception for cancer incidence that has real limitations.",
    limitations: "The findings apply to healthy adults without a deficiency, and the possible small cancer effect has real limitations.",
    wouldChange: "Better trials showing a clear benefit for heart disease, cancer, or death in healthy adults.",
    sources: [
      { title: "Vitamin, Mineral, and Multivitamin Supplementation to Prevent Cardiovascular Disease and Cancer", publisher: "USPSTF / JAMA", year: 2022, url: "https://www.uspreventiveservicestaskforce.org/uspstf/document/RecommendationStatementFinal/vitamin-supplementation-to-prevent-cvd-and-cancer-preventive-medication" },
    ],
  },
  {
    id: "probiotics-gut-health",
    claim: "Probiotics improve gut health",
    aliases: ["probiotic yogurt", "gut bacteria supplements", "probiotics for digestion", "gut health"],
    verdict: "limited",
    short: "Benefit is real but depends heavily on strain and condition, not a blanket fix.",
    explanation:
      "Current gastroenterology guidelines only recommend probiotics within clinical trials for specific conditions like IBS, Crohn's disease, and C. diff infection, not as a general-purpose gut-health booster for everyone.",
    limitations: "Results depend on the strain and the condition, so one finding doesn't apply to every probiotic.",
    wouldChange: "Trials showing a specific strain improves gut health in people without a diagnosed condition.",
    sources: [
      { title: "AGA Clinical Practice Guidelines on Probiotics", publisher: "Gastroenterology (American Gastroenterological Association)", year: 2020, url: "https://doi.org/10.1053/j.gastro.2020.05.059" },
    ],
  },
  {
    id: "energy-drinks-teens",
    claim: "Energy drinks are bad for teens",
    aliases: ["red bull", "monster energy", "celsius drink", "caffeine for teenagers", "energy drink heart"],
    verdict: "limited",
    short: "Linked to several health issues, but mostly through correlational data.",
    explanation:
      "A 2024 review of 57 studies linked energy drink consumption in teens to mental health issues, ADHD symptoms, insulin resistance, and tooth damage. Most of this evidence is correlational rather than proven cause-and-effect.",
    limitations: "Most of the evidence is correlational, so it can't prove energy drinks cause these problems.",
    wouldChange: "Controlled studies that show cause and effect, in either direction.",
    sources: [
      { title: "Energy drink consumption and health outcomes in adolescents", publisher: "Public Health", year: 2024, url: "https://doi.org/10.1016/j.puhe.2023.08.024" },
    ],
  },

  // ---------- UNCLEAR (6) ----------
  {
    id: "water-8-glasses",
    claim: "You need to drink 8 glasses of water a day",
    aliases: ["how much water should i drink", "8x8 water rule", "two liters of water", "drink more water", "hydration"],
    verdict: "unclear",
    short: "There's no strong evidence behind this exact number.",
    explanation:
      "There's no strong clinical evidence behind this specific number. Actual water needs vary by body size, activity level, climate, and diet, since food also provides water.",
    limitations: "Actual needs vary with body size, activity, climate, and diet, so no single number fits everyone.",
    wouldChange: "A strong clinical trial showing a specific daily amount that benefits most people.",
    sources: [
      { title: "Dietary Reference Intakes for Water, Potassium, Sodium, Chloride, and Sulfate", publisher: "National Academies of Sciences, Engineering, and Medicine", year: 2005, url: "https://nap.nationalacademies.org/10925" },
    ],
  },
  {
    id: "intermittent-fasting-benefits",
    claim: "Intermittent fasting has proven health benefits beyond calorie restriction",
    aliases: ["16:8 fasting", "fasting for weight loss", "skipping breakfast", "time restricted eating", "one meal a day"],
    verdict: "unclear",
    short: "Works about as well as regular calorie restriction, not clearly superior.",
    explanation:
      "A 2025 review of 99 randomized trials with over 6,500 participants found intermittent fasting produces weight loss similar to standard calorie-restricted diets, not clearly superior. Alternate-day fasting showed a modest short-term edge, but researchers say longer studies are needed.",
    limitations: "Longer studies are still needed, and the short-term edge for alternate-day fasting was modest.",
    wouldChange: "Longer trials showing intermittent fasting clearly beats standard calorie restriction.",
    sources: [
      { title: "Intermittent fasting strategies and their effects on body weight and other cardiometabolic risk factors: systematic review and network meta-analysis", publisher: "The BMJ", year: 2025, url: "https://doi.org/10.1136/bmj-2024-082007" },
    ],
  },
  {
    id: "detox-tea-cleanse",
    claim: "Detox teas and juice cleanses remove toxins from your body",
    aliases: ["detox", "juice cleanse", "liver cleanse", "flush out toxins", "colon cleanse", "skinny tea", "detox foot pads"],
    verdict: "unclear",
    short: "No evidence they work, but also almost no studies exist either way.",
    explanation:
      "The National Center for Complementary and Integrative Health (part of NIH) states the liver and kidneys already handle detoxification in healthy people, and marketed detox products aren't proven to remove specific toxins. A 2015 review found zero human clinical trials on detox diets at all. Any weight loss comes from severe calorie restriction and typically returns once normal eating resumes.",
    limitations: "Almost no human trials exist, so the lack of evidence reflects a lack of research.",
    wouldChange: "Well-designed human trials showing a detox product removes specific toxins.",
    sources: [
      { title: "Detoxes and Cleanses: What You Need to Know", publisher: "NCCIH (NIH)", year: 2019, url: "https://www.nccih.nih.gov/health/detoxes-and-cleanses-what-you-need-to-know" },
      { title: "Detox diets for toxin elimination and weight management: a critical review", publisher: "PubMed", year: 2015, url: "https://pubmed.ncbi.nlm.nih.gov/25522674/" },
    ],
  },
  {
    id: "mouth-taping-sleep",
    claim: "Mouth taping helps you sleep better",
    aliases: ["taping your mouth shut at night", "mouth tape snoring", "nose breathing while sleeping"],
    verdict: "unclear",
    short: "Barely studied, and some research flags a safety risk.",
    explanation:
      "A 2025 review of 10 small studies (233 people total) found only 2 showed any benefit, while 4 raised concerns about suffocation risk. This is a case of too little research existing yet, not research disproving the idea.",
    limitations: "The 10 studies reviewed were small (233 people total), and the safety concern came from some of them.",
    wouldChange: "Larger, well-designed trials on both the benefits and the safety.",
    caution: "Some studies flagged a suffocation risk. This isn't just 'unproven,' it may carry real safety concerns.",
    sources: [
      { title: "Mouth taping for sleep: a systematic review", publisher: "PMC", year: 2025, url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12094774" },
    ],
  },
  {
    id: "carrots-night-vision",
    claim: "Eating carrots dramatically improves your night vision",
    aliases: ["carrots help you see in the dark", "carrots and eyesight", "vitamin a vision"],
    verdict: "unclear",
    short: "Vitamin A matters for vision, but carrots won't give you superhuman eyesight.",
    explanation:
      "Carrots contain vitamin A, which is genuinely necessary for normal vision. But the popular version of this myth, that eating lots of carrots gives exceptional night vision, traces back to WWII-era British propaganda used to cover for early radar technology. Getting adequate vitamin A supports normal vision; eating more than you need doesn't improve vision beyond that.",
    limitations: "Vitamin A is needed for normal vision, so the myth exaggerates something partly true.",
    wouldChange: "Research showing extra carrots improve vision in people who already get enough vitamin A.",
    sources: [
      { title: "Common Eye and Vision Myths", publisher: "American Academy of Ophthalmology", year: 2026, url: "https://www.aao.org/eye-health/tips-prevention/five-vision-myths" },
    ],
  },
  {
    id: "cold-plunges-immunity",
    claim: "Cold plunges boost your immune system",
    aliases: ["ice bath", "cold showers immune system", "cold water immersion", "wim hof"],
    verdict: "unclear",
    short: "A big review found no immune benefit, and one marker briefly got worse.",
    explanation:
      "A 2025 meta-analysis of 11 trials found no effect on immune function, and inflammation markers actually rose short-term after cold exposure. One single study found fewer sick days among people taking cold showers, but one study isn't enough to call this settled either way.",
    limitations: "The review covered 11 trials, and one study found fewer sick days, so the picture isn't settled.",
    wouldChange: "Larger trials showing fewer infections or better immune markers after cold exposure.",
    sources: [
      { title: "Cold water immersion and immune function: a meta-analysis", publisher: "PubMed", year: 2025, url: "https://pubmed.ncbi.nlm.nih.gov/39879231/" },
    ],
  },

  // ---------- CONTRADICTS (8; blue light is now Unclear) ----------
  {
    id: "mmr-vaccine-autism",
    claim: "The MMR vaccine causes autism",
    aliases: ["vaccines cause autism", "vaccine autism", "measles vaccine autism", "mmr shot"],
    verdict: "contradicts",
    short: "Large studies covering hundreds of thousands of children find no link.",
    explanation:
      "Large epidemiological studies and systematic reviews haven't found an increased risk of autism from MMR vaccination. A nationwide Danish cohort study of 657,461 children found no increased autism risk among vaccinated children, including those considered higher-risk for autism. A WHO evidence review published in September 2026 concluded the most methodologically rigorous research doesn't support a causal link between vaccines and autism.",
    limitations: "These are observational studies, since children can't be randomly assigned to go unvaccinated.",
    wouldChange: "Large, rigorous studies finding a higher autism risk after MMR vaccination.",
    sources: [
      { title: "Measles, Mumps, Rubella Vaccination and Autism: A Nationwide Cohort Study", publisher: "Annals of Internal Medicine", year: 2019, url: "https://pubmed.ncbi.nlm.nih.gov/30831578/" },
      { title: "Vaccines, thiomersal and autism spectrum disorder: evidence review 2010–2025", publisher: "World Health Organization", year: 2025, url: "https://www.who.int/publications/i/item/9789240123533" },
    ],
  },
  {
    id: "antibiotics-cold-flu",
    claim: "Antibiotics can treat colds and the flu",
    aliases: ["antibiotics for a virus", "z-pack for a cold", "amoxicillin for the flu", "antibiotics for a cold"],
    verdict: "contradicts",
    short: "No. Antibiotics don't work on viruses.",
    explanation:
      "Antibiotics work against bacteria, not viruses. Colds and the flu are viral illnesses, so antibiotics don't treat the underlying infection or speed recovery from an uncomplicated viral cold or flu. A Cochrane review found no benefit from antibiotics for colds specifically, and taking them unnecessarily still causes side effects and contributes to antibiotic resistance.",
    limitations: "This applies to uncomplicated viral colds and flu, not to bacterial infections.",
    wouldChange: "Trials showing antibiotics speed recovery from an uncomplicated viral cold or flu.",
    sources: [
      { title: "Antibiotics Do Not Treat Viruses", publisher: "CDC", year: 2026, url: "https://www.cdc.gov/antibiotic-use/communication-resources/wrong-tool-for-virus.html" },
      { title: "Antibiotics for the common cold", publisher: "Cochrane Database of Systematic Reviews", year: 2013, url: "https://doi.org/10.1002/14651858.CD000247.pub3" },
    ],
  },
  {
    id: "sugar-hyperactivity",
    claim: "Sugar causes hyperactivity in children",
    aliases: ["sugar rush", "sugar high in kids", "sugar and adhd", "candy makes kids hyper"],
    verdict: "contradicts",
    short: "No. At least 12 controlled trials found no link.",
    explanation:
      "At least 12 double-blind, randomized controlled trials have tested this, including in children described as 'sugar-sensitive' and those with ADHD. None found a link between sugar intake and hyperactive behavior. A 1995 meta-analysis of these controlled trials found that sugar didn't affect children's behavior or thinking, though it couldn't rule out a small effect in some children. One study found that when mothers were simply told (falsely) their child had eaten sugar, they rated the child as significantly more hyperactive. That suggests the effect comes from expectation, not sugar.",
    limitations: "The conclusion rests on controlled trials, which can test cause. Studies that only watch children can find that sugar and hyperactivity go together, but they can't show that sugar causes it. Parents' expectations can also change how they rate behavior.",
    wouldChange: "A well-controlled trial showing a clear effect of sugar on children's behavior.",
    sources: [
      { title: "The effect of sugar on behavior or cognition in children. A meta-analysis", publisher: "JAMA", year: 1995, url: "https://pubmed.ncbi.nlm.nih.gov/7474248/" },
      { title: "Festive medical myths", publisher: "BMJ", year: 2008, url: "https://hdl.handle.net/1805/4262" },
      { title: "Effects of sugar ingestion expectancies on mother-child interactions", publisher: "Journal of Abnormal Child Psychology", year: 1994, url: "https://uknowledge.uky.edu/psychology_facpub/13" },
    ],
  },
  {
    id: "knuckle-cracking-arthritis",
    claim: "Cracking your knuckles causes arthritis",
    aliases: ["cracking your knuckles", "popping knuckles", "cracking joints causes arthritis"],
    verdict: "contradicts",
    short: "Studies comparing crackers to non-crackers find no difference.",
    explanation:
      "Studies comparing habitual knuckle-crackers with people who don't crack their knuckles haven't found an increased risk of hand osteoarthritis. One case-control study found that neither years of cracking nor cumulative amount of cracking was significantly associated with osteoarthritis.",
    limitations: "The evidence comes from comparison studies, including one case-control study. They compare people who crack their knuckles with people who don't, so they show no link, but no long-term trial has tested it.",
    wouldChange: "A long-term study following knuckle-crackers over time and finding more hand osteoarthritis.",
    sources: [
      { title: "Knuckle cracking and hand osteoarthritis", publisher: "Journal of the American Board of Family Medicine", year: 2011, url: "https://www.jabfm.org/content/24/2/169" },
      { title: "Effect of habitual knuckle cracking on hand function", publisher: "Annals of the Rheumatic Diseases", year: 1990, url: "https://pubmed.ncbi.nlm.nih.gov/2344210/" },
    ],
  },
  {
    id: "natural-products-safer",
    claim: "Herbal or 'natural' products are automatically safer than medicines",
    aliases: ["natural remedies are safe", "herbal supplements are safe", "essential oils are safe", "chemical free", "natural vs medicine"],
    verdict: "contradicts",
    short: "'Natural' isn't a safety guarantee.",
    explanation:
      "Natural products can cause side effects, interact with medications, or cause serious harm. NCCIH notes some herbal products have been linked to liver injury, and supplements can interact with prescription drugs in unpredictable ways.",
    limitations: "This says natural isn't automatically safe. It doesn't say every herbal product is harmful.",
    wouldChange: "Safety evidence for one specific product would apply to that product only, not to all natural products.",
    sources: [
      { title: "Natural Doesn't Necessarily Mean Safer, or Better", publisher: "NIH NCCIH", year: 2023, url: "https://www.nccih.nih.gov/health/know-science/natural-doesnt-mean-better" },
    ],
  },
  {
    id: "acne-dirty-skin",
    claim: "Acne is caused by dirty skin, so washing more will clear it",
    aliases: ["washing your face clears acne", "pimples from dirt", "acne hygiene", "breakouts"],
    verdict: "contradicts",
    short: "Acne comes from clogged pores and bacteria, not dirt.",
    explanation:
      "Acne develops when pores become clogged with oil and dead skin cells, with bacteria and inflammation contributing to some lesions. Blackheads aren't black because they're filled with dirt. The material darkens after reacting with oxygen. Dermatologists actually warn that over-washing or scrubbing acne-prone skin can irritate it and make breakouts worse.",
    limitations: "Acne has several causes, and bacteria and inflammation play a role in some lesions.",
    wouldChange: "Studies showing that washing more often clears acne.",
    sources: [
      { title: "Acne - Symptoms and causes", publisher: "Mayo Clinic", year: 2024, url: "https://www.mayoclinic.org/diseases-conditions/acne/symptoms-causes/syc-20368047" },
    ],
  },
  {
    id: "blue-light-eye-damage",
    claim: "Blue light from your phone permanently damages your eyes",
    aliases: ["screen time hurts your eyes", "phones ruin eyesight", "blue light glasses", "screens make you go blind"],
    // The team changed this from Contradicts to Unclear on Dec 13, 2026, while they review the exact claim:
    // the evidence depends on the exposure and the outcome.
    verdict: "unclear",
    short: "Studies in people haven't shown permanent damage from normal screen use, but the question isn't settled.",
    explanation:
      "Current human evidence hasn't shown that the small amount of blue light from phones and computer screens causes retinal damage or age-related macular degeneration. Long screen sessions can cause temporary eye strain and dry eyes, and nighttime exposure can interfere with sleep, but those are different from permanent eye damage.",
    limitations: "The evidence covers normal screen use, and long sessions can still cause temporary eye strain and affect sleep.",
    wouldChange: "Long-term human studies linking screen blue light to retinal damage.",
    sources: [
      { title: "Should You Be Worried About Blue Light?", publisher: "American Academy of Ophthalmology", year: 2021, url: "https://www.aao.org/eye-health/tips-prevention/should-you-be-worried-about-blue-light" },
    ],
  },
  {
    id: "cold-weather-catching-cold",
    claim: "Cold weather directly causes you to catch a cold",
    aliases: ["going outside with wet hair makes you sick", "wet hair cold", "cold weather makes you sick", "catching a cold from being cold", "winter colds"],
    verdict: "contradicts",
    short: "No. Colds are caused by viruses, not temperature.",
    explanation:
      "Colds are caused by viruses, not temperature. Cold weather doesn't cause illness by itself, but it does increase your chances of catching one: people spend more time indoors in close contact with others, and dry winter air can make nasal passages more susceptible to infection.",
    limitations: "Cold weather raises your chances indirectly, through time indoors near others and dry air.",
    wouldChange: "Evidence that cold temperature alone, without a virus, causes a cold.",
    sources: [
      { title: "Can Cold Weather Cause a Cold?", publisher: "Mayo Clinic Minute", year: 2024, url: "https://newsnetwork.mayoclinic.org/discussion/1-16mayo-clinic-minute-can-cold-weather-cause-a-cold/" },
    ],
  },
  // ---------- Added by the team on Dec 13, 2026 (UNCLEAR) ----------
  // Kept at the end so the accuracy test's earlier claim numbers don't move.
  {
    id: "cold-weather-arthritis",
    claim: "Cold weather worsens arthritis pain",
    aliases: ["weather and joint pain", "arthritis and weather", "joints ache when it's cold", "cold makes arthritis worse"],
    verdict: "unclear",
    short: "Studies disagree, and none show that cold itself causes the pain.",
    explanation:
      "A 2023 review of 14 observational studies found that lower temperatures went along with more osteoarthritis pain. Those studies only watched people, so they can't show that cold causes the pain. A review of studies in people with rheumatoid arthritis found no link between pain and temperature across groups of people, though in two studies a small share of people seemed sensitive to weather changes.",
    limitations: "The studies only watched people and measured weather and pain in different ways, so they show links, not causes, and their results don't agree.",
    wouldChange: "Well-designed studies that measure weather and pain the same way, or controlled studies of temperature and joint pain.",
    sources: [
      { title: "Associations between weather conditions and osteoarthritis pain: a systematic review and meta-analysis", publisher: "Annals of Medicine", year: 2023, url: "https://pubmed.ncbi.nlm.nih.gov/37078741/" },
      { title: "Effect of weather on arthritis (on Smedslund and Hagen's review in the European Journal of Pain)", publisher: "International Association for the Study of Pain", url: "https://www.iasp-pain.org/publications/relief-news/article/effect-of-weather-on-arthritis/" },
    ],
  },
];
