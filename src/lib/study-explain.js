// "Explain this study": five ways to read one paper, built by code from its PubMed record (api/_lib/study.ts)
// and MedCheck's own notes. No AI writes any of it. What a kind of study can and can't show is our own fixed
// wording, and anything the authors say is a quote. When the record doesn't have something, it says so.

export const WAYS = [
  { id: "simple", label: "Like I'm 13" },
  { id: "science", label: "Scientific" },
  { id: "limits", label: "Its limits" },
  { id: "meaning", label: "What it means" },
  { id: "compare", label: "Compare" },
];

// `rank` is how much one good study of this kind usually tells you, for "Compare". It isn't a grade.
const KINDS = {
  "Meta-analysis": {
    rank: 5, many: true,
    simple: "Lots of teams studied the same question. This paper gathered their results and added them up, so one odd result can't fool you as easily.",
    design: "A meta-analysis: it pools the numbers from several studies into one overall result.",
    cause: "It can show cause only if the studies inside it were experiments. If they only watched people, adding them up still only shows a link.",
    limits: ["It's only as good as the studies it adds up.", "Those studies may have tested different people, amounts or lengths of time."],
  },
  "Systematic review": {
    rank: 5, many: true,
    simple: "The authors went looking for every good study on a question, using rules they set ahead of time, then weighed what they found together.",
    design: "A systematic review: a planned search for all the studies on a question, judged with set rules.",
    cause: "It can show cause only if the studies inside it were experiments.",
    limits: ["It's only as good as the studies it found.", "Studies that found nothing often don't get published, so a review can miss them."],
  },
  Guideline: {
    rank: 5, many: true,
    simple: "A group of experts read the research and wrote down what they think people should do.",
    design: "A guideline: recommendations from an expert group, based on the research at the time.",
    cause: "It isn't an experiment. It passes on what experts concluded from other studies.",
    limits: ["Parts of a guideline can rest on expert opinion when studies are missing.", "Guidelines go out of date when new research comes out."],
  },
  "Randomized trial": {
    rank: 4,
    simple: "People were put into groups by chance, like flipping a coin. One group tried the thing and the other didn't. Because chance picked the groups, a difference at the end probably came from the thing they tried.",
    design: "A randomized trial: chance decides who gets what, so the groups start out alike.",
    cause: "Yes. This is the best kind of single study for showing that one thing causes another.",
    limits: ["One trial can still be wrong by luck, so other teams need to repeat it.", "The people in it may not be like you, in age or in health."],
  },
  "Clinical trial": {
    rank: 3,
    simple: "Researchers had people try something and measured what happened.",
    design: "A clinical trial: people are given something and followed. PubMed doesn't say chance picked the groups.",
    cause: "Maybe. Without groups picked by chance, something else could explain the result.",
    limits: ["The groups may have been different before it even started.", "One trial needs to be repeated by other teams."],
  },
  "Observational study": {
    rank: 2,
    simple: "Researchers watched what people already do and looked for patterns. Nobody was asked to change anything.",
    design: "An observational study: it records what people do and what happens, without changing anything.",
    cause: "No. It can find a link, but something else could be behind it.",
    limits: ["A link isn't proof of a cause. People who do one healthy thing often do others too.", "People don't always remember or report their habits correctly."],
  },
  Review: {
    rank: 2, many: true,
    simple: "Someone who knows the topic read many studies and summed them up. They chose which studies to include.",
    design: "A review: an overview of a topic. PubMed doesn't list it as a systematic review, so its authors may have picked which studies to cover.",
    cause: "Not by itself. It passes on what other studies found.",
    limits: ["The authors may have chosen which studies to include, so it can lean one way.", "It doesn't test anything new."],
  },
  "Case report": {
    rank: 1,
    simple: "A doctor wrote about what happened to one person, or a few people.",
    design: "A case report: a description of one or a few patients.",
    cause: "No. One person's story can't show what caused it.",
    limits: ["There's no one to compare with.", "What happened to one person may not happen to anyone else."],
  },
  "Editorial or letter": {
    rank: 0,
    simple: "This is someone's opinion or a comment, not a study.",
    design: "An editorial, comment or letter. It isn't a study.",
    cause: "No. It doesn't test anything.",
    limits: ["It's one person's or group's view."],
  },
};
const UNKNOWN = {
  rank: null,
  simple: "PubMed doesn't say what kind of study this is, so check the paper itself before you lean on it.",
  design: "PubMed doesn't label the kind of study.",
  cause: "We can't tell from its label. Look for whether people were put into groups by chance.",
  limits: ["Without knowing what kind of study it is, it's hard to say how much it can prove."],
};
export const kindOf = (type) => KINDS[type] ?? UNKNOWN;

const aKind = (type) => (type ? `${/^[aeiou]/i.test(type) ? "an" : "a"} ${type.toLowerCase()}` : "a study PubMed doesn't label");

// Words that turn up in summaries, in plain English. Only the ones in the quote are shown.
const WORDS = [
  [/\bplacebo\b/i, "Placebo", "a fake treatment with nothing active in it, used to compare"],
  [/\bstatistically significant|\bsignificant(ly)?\b/i, "Significant", "unlikely to be just luck. It doesn't mean big or important"],
  [/\bconfidence interval|\b95% ?CI\b|\bCI\b/, "Confidence interval (CI)", "the range the real answer is probably in"],
  [/\bp\s?[<=>]/i, "p value", "how surprising the result would be if nothing were really going on. Smaller means more surprising"],
  [/\b(risk ratio|relative risk|RR)\b/, "Risk ratio (RR)", "how the risk in one group compares with another. 1 means no difference"],
  [/\b(odds ratio|OR)\b/, "Odds ratio (OR)", "how the odds in one group compare with another. 1 means no difference"],
  [/\b(hazard ratio|HR)\b/, "Hazard ratio (HR)", "how fast something happens in one group next to another. 1 means no difference"],
  [/\b(standardi[sz]ed mean difference|SMD)\b/, "Standardized mean difference (SMD)", "the size of an effect on a shared scale. Around 0.2 is often called small"],
  [/\bmeta-analys[ie]s\b/i, "Meta-analysis", "a paper that adds up the results of many studies"],
  [/\bsystematic review/i, "Systematic review", "a planned search for every good study on a question"],
  [/\brandomi[sz]ed\b/i, "Randomized", "chance decided which group people went in"],
  [/\bobservational\b/i, "Observational", "the researchers only watched, and didn't change anything"],
  [/\bcohort/i, "Cohort", "a group of people followed over time"],
  [/\bcross-sectional\b/i, "Cross-sectional", "a snapshot at one moment, so it can't show what came first"],
  [/\bheterogene(ity|ous)\b/i, "Heterogeneity", "how different the studies' results were from each other"],
  [/\brisk of bias\b/i, "Risk of bias", "how likely it is that the way a study was done tilted its result"],
  [/\bconfound/i, "Confounding", "when something else is really behind a link"],
  [/\b(associated|association|associations)\b/i, "Associated", "two things go together. It doesn't mean one causes the other"],
  [/\bcausal(ity)?\b/i, "Causal", "one thing really makes the other happen"],
  [/\befficac(y|ious)\b/i, "Efficacy", "how well something works in a study"],
  [/\badverse (events?|effects?)\b/i, "Adverse effects", "unwanted effects or side effects"],
  [/\bmorbidity\b/i, "Morbidity", "being ill"],
  [/\bmortality\b/i, "Mortality", "deaths"],
  [/\bincidence\b/i, "Incidence", "new cases in a period of time"],
  [/\bprevalence\b/i, "Prevalence", "how many people have it"],
  [/\bprophyla(xis|ctic)\b/i, "Prophylaxis", "preventing something before it happens"],
  [/\bcognitive\b/i, "Cognitive", "to do with thinking, memory and attention"],
  [/\bcardiovascular\b/i, "Cardiovascular", "to do with the heart and blood vessels"],
  [/\bglyc(a)?emic\b/i, "Glycemic", "to do with blood sugar"],
  [/\badiposity\b/i, "Adiposity", "body fat"],
  [/\bin vitro\b/i, "In vitro", "in a lab dish, not in people"],
];
/** The hard words in some text: [{ word, means }], at most `max`. */
export function hardWords(text, max = 5) {
  return WORDS.filter(([re]) => re.test(text || "")).slice(0, max).map(([, word, means]) => ({ word, means }));
}

const POINTS = { supports: "It points toward the claim.", against: "It points against the claim.", mixed: "It found mixed results on the claim.", unclear: "It didn't give a clear answer on the claim." };
export const pointsText = (note) => (note ? POINTS[note.finding] : null);

/** How big it was, in the words of its own summary. */
export function sizeText(study) {
  const parts = [study.studies, study.people].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
const OLD_AFTER = 15;

/** One way of reading a study, as blocks: { text }, { quote, from }, { list }, { words } or { facts }.
 *  `note` is what MedCheck's notes say it found about this claim, when there are any. */
export function explain(way, study, { topic, note = null, year = new Date().getFullYear() }) {
  const kind = kindOf(study.type), size = sizeText(study);
  const noQuote = { text: study.has_abstract ? "We couldn't pick out the authors' conclusion by code. Open the paper on PubMed to read it." : "PubMed has no summary for this paper. Open it to read more." };
  const said = study.conclusion ? { quote: study.conclusion, from: "The authors' conclusion" } : noQuote;
  const pulled = study.notice === "retracted" ? [{ warn: "The journal has withdrawn this paper. Don't rely on it." }] : [];
  if (way === "simple") {
    const quoted = study.plain ?? study.conclusion;
    return [
      ...pulled, { title: "What they did", text: `${kind.simple}${size ? ` Its summary mentions ${size}.` : ""}` },
      { title: "What they say they found", ...(study.plain ? { quote: study.plain, from: "The authors' own plain-language summary" } : said) },
      ...(quoted ? [{ title: "Hard words", words: hardWords(quoted) }].filter((b) => b.words.length) : []),
      ...(note ? [{ title: "So, about our claim", text: `${pointsText(note)} The claim is "${topic.claim}."` }] : []),
    ];
  }
  if (way === "science") {
    return [
      ...pulled, { title: "Design", text: kind.design },
      { facts: [["Journal", study.journal], ["Published", study.published], ["Size", size && `${size} (from its summary)`], ["Trial number", study.registered], ["DOI", study.doi]].filter(([, v]) => v) },
      ...(study.results ? [{ title: "A main result", quote: study.results, from: "From the results" }] : []),
      { title: "Conclusion", ...said },
      ...[{ title: "Terms", words: hardWords(`${study.results ?? ""} ${study.conclusion ?? ""}`, 7) }].filter((b) => b.words.length),
    ];
  }
  if (way === "limits") {
    const list = [
      ...kind.limits,
      note?.link_only && "It only found a link, so it can't show that one thing causes the other.",
      note?.small_effect && "The effect was small, or showed up only in some people.",
      study.year && year - study.year > OLD_AFTER && `It came out in ${study.year}, so newer research may have changed the picture.`,
      study.notice === "corrected" && "The journal published a correction to it.",
      study.notice === "concern" && "The journal has warned readers about it.",
      study.notice === "updated" && "A newer version of it exists.",
    ].filter(Boolean);
    return [
      ...pulled, ...(study.limits ? [{ title: "What the authors say", quote: study.limits, from: "From its summary" }] : []),
      { title: study.type ? `Limits of ${aKind(study.type)}` : "Limits to keep in mind", list },
      { text: `${study.limits ? "" : "We didn't find a limitation in its summary. The full paper usually lists them. "}We only read the summary, not the full paper.` },
    ];
  }
  if (way === "meaning") {
    const n = topic.sources.length;
    return [
      ...pulled, { title: "Can it show cause?", text: note?.link_only ? "No. It only found a link, and something else could be behind it." : kind.cause },
      { title: "For this claim", text: `${note ? pointsText(note) : "We don't have a note on which way it points, so read its conclusion below."} ${n > 1 ? `It's 1 of ${n} sources on this page, and the rating looks at all of them together.` : "It's the only source on this page, so the rating leans on it a lot."}` },
      ...(note ? [] : [said]),
      { title: "For you", text: "One study is a reason to be curious, not a reason to change a medicine, a diet or a treatment. Ask a doctor or pharmacist about your own health." },
    ];
  }
  return [];
}

/** Two studies side by side: rows of [name, first, second], and one line on which kind usually tells you more. */
export function compare(a, b, noteA = null, noteB = null) {
  const cause = (s, note) => (note?.link_only ? "No, only a link" : kindOf(s.type).cause.split(/[.,]/)[0].replace(/^It can show cause only if.*/, "Only if its studies were experiments").replace(/^(It isn't an experiment|Not by itself).*/, "Not by itself").replace(/^We can't tell.*/, "Can't tell"));
  const points = (note) => (note ? { supports: "Toward it", against: "Against it", mixed: "Mixed results", unclear: "No clear answer" }[note.finding] : null);
  const rows = [
    ["Kind", a.type ?? "Not labeled", b.type ?? "Not labeled"],
    ["Published", a.published ?? "Not given", b.published ?? "Not given"],
    ["Size", sizeText(a) ?? "Not found in summary", sizeText(b) ?? "Not found in summary"],
    ["Can it show cause?", cause(a, noteA), cause(b, noteB)],
    ...(noteA || noteB ? [["On this claim", points(noteA) ?? "No note", points(noteB) ?? "No note"]] : []),
  ];
  const [x, y] = [kindOf(a.type).rank, kindOf(b.type).rank];
  const gone = [a, b].filter((s) => s.notice === "retracted");
  const verdict = gone.length === 2 ? "Both papers were withdrawn by their journals, so don't rely on either."
    : gone.length ? `The ${gone[0] === a ? "first" : "second"} paper was withdrawn by its journal, so don't rely on it.`
    : x === null || y === null ? "PubMed doesn't label one of these, so we can't say which kind usually tells you more."
    : x === y ? "These kinds of studies usually carry about the same weight. Look at their size, their age and who was in them."
    : `Usually ${aKind((x > y ? a : b).type)} tells you more than ${aKind((x > y ? b : a).type)}. A careful small study can still beat a sloppy big one.`;
  return { rows, verdict };
}

export function authorLine(study, max = 3) {
  if (!study?.authors?.length) return null;
  const shown = study.authors.slice(0, max), more = study.authors.length - shown.length + study.more_authors;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}
