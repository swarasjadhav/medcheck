// One shared definition of the four evidence ratings.
// The app and the link-preview build step (scripts/prerender-claims.mjs)
// both read from here, so changing a label or color updates everywhere.
//
// `color` is for the meter bars. `text` is a darker shade for small text on
// light backgrounds: every one is at least 5:1 on the off-white and white backgrounds (WCAG AA
// asks for 4.5:1). Bar colors are at least 3:1, the bar for shapes.
export const EVIDENCE_LEVELS = {
  strong: { label: "Strong evidence", value: 4, color: "#148A5B", text: "#0C6843", verdict: "True", verdictNote: "Strong evidence supports it." },
  limited: { label: "Limited evidence", value: 3, color: "#B97400", text: "#7F4F00", verdict: "Possibly true", verdictNote: "Some evidence supports it, but not enough to be sure." },
  unclear: { label: "Unclear / mixed", value: 2, color: "#64748B", text: "#4A5A70", verdict: "Unclear", verdictNote: "The studies disagree or are too weak to tell." },
  contradicts: { label: "Contradicts claim", value: 1, color: "#C62F3B", text: "#A3222D", verdict: "False", verdictNote: "The evidence goes against it." },
};
// `verdict` is the plain answer to "is it true?" that the chat and AI answers show, worked out
// from the rating in code, never written by the AI.

// Each rating's light tint (cards and badges), and its bar color for dark backgrounds (the welcome
// tour). tests/theme.test.ts checks that the text can be read on the tint.
export const LEVEL_THEMES = {
  strong: { tint: "#E3F5EC", barOnDark: "#56CC9F" },
  limited: { tint: "#FDF2DB", barOnDark: "#EBB44F" },
  unclear: { tint: "#EDF0F5", barOnDark: "#A9B7CF" },
  contradicts: { tint: "#FCEBEC", barOnDark: "#F58D93" },
};

// Strongest to weakest, for lists and the quiz.
export const LEVEL_ORDER = ["strong", "limited", "unclear", "contradicts"];

// What each rating means. Shown on the "How we rate evidence" page and in the quiz.
export const LEVEL_DEFINITIONS = {
  strong:
    "A systematic review of randomized trials, or several large trials, found consistent results that support the claim.",
  limited:
    "There is some good evidence, but the effect is small, applies only to some people, or comes mostly from observational studies.",
  unclear:
    "There are few studies, the results conflict, or the studies are low quality, so we can't say either way yet.",
  contradicts: "Good-quality studies show the claim is false.",
};
