// One shared definition of the four evidence ratings.
// The app and the link-preview build step (scripts/prerender-claims.mjs)
// both read from here, so changing a label or color updates everywhere.
//
// `color` is for the meter bars. `text` is a darker shade for small text on
// light backgrounds: every one is at least 5:1 on the cream and white backgrounds (WCAG AA
// asks for 4.5:1). Bar colors are at least 3:1, the bar for shapes.
export const EVIDENCE_LEVELS = {
  strong: { label: "Strong evidence", value: 4, color: "#2D7D6E", text: "#256B5E", verdict: "True", verdictNote: "Strong evidence supports it." },
  limited: { label: "Limited evidence", value: 3, color: "#4A6FA5", text: "#3F6293", verdict: "Possibly true", verdictNote: "Some evidence supports it, but not enough to be sure." },
  unclear: { label: "Unclear / mixed", value: 2, color: "#8B8378", text: "#6F675C", verdict: "Unclear", verdictNote: "The studies disagree or are too weak to tell." },
  contradicts: { label: "Contradicts claim", value: 1, color: "#C4571F", text: "#9E4417", verdict: "False", verdictNote: "The evidence goes against it." },
};
// `verdict` is the plain answer to "is it true?" that the chat and AI answers show, worked out
// from the rating in code, never written by the AI.

// Card colors, so claims don't all look the same. Each rating has a light tint (lists) and a dark
// background (the Feed), plus bar colors for dark backgrounds. Checked: the rating's text color is
// at least 4.8:1 on its tint, cream text at least 11:1 on its dark background, and the light bars
// at least 5:1 on every dark background.
export const LEVEL_THEMES = {
  strong: { tint: "#E6F3EF", dark: ["#143E36", "#0F302A"], barOnDark: "#6FC2AF" },
  limited: { tint: "#E8EFF8", dark: ["#1C3150", "#152640"], barOnDark: "#8FB0E0" },
  unclear: { tint: "#F2EFEA", dark: ["#302C36", "#25222A"], barOnDark: "#B8B0A5" },
  contradicts: { tint: "#FBEAE1", dark: ["#4A2014", "#3A180F"], barOnDark: "#EE9268" },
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
