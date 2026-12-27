// One shared definition of the four evidence ratings.
// The app and the link-preview build step (scripts/prerender-claims.mjs)
// both read from here, so changing a label or color updates everywhere.
//
// `color` is for the meter bars. `text` is a darker shade for small text on
// light backgrounds: every one is at least 5:1 on the ice white and white backgrounds (WCAG AA
// asks for 4.5:1). Bar colors are at least 3:1, the bar for shapes.
export const EVIDENCE_LEVELS = {
  strong: { label: "Strong evidence", value: 4, color: "#12805C", text: "#0F6B4D", verdict: "True", verdictNote: "Strong evidence supports it." },
  limited: { label: "Limited evidence", value: 3, color: "#B97400", text: "#855200", verdict: "Possibly true", verdictNote: "Some evidence supports it, but not enough to be sure." },
  unclear: { label: "Unclear / mixed", value: 2, color: "#64748B", text: "#50607A", verdict: "Unclear", verdictNote: "The studies disagree or are too weak to tell." },
  contradicts: { label: "Contradicts claim", value: 1, color: "#C62F3B", text: "#A8232F", verdict: "False", verdictNote: "The evidence goes against it." },
};
// `verdict` is the plain answer to "is it true?" that the chat and AI answers show, worked out
// from the rating in code, never written by the AI.

// Card colors, so claims don't all look the same. Each rating has a light tint (lists) and a dark
// background (the welcome tour), plus bar colors for dark backgrounds. Checked: the rating's text color is
// at least 4.8:1 on its tint, cream text at least 11:1 on its dark background, and the light bars
// at least 5:1 on every dark background.
export const LEVEL_THEMES = {
  strong: { tint: "#E6F5EF", dark: ["#0F3A34", "#0B2A2C"], barOnDark: "#56CC9F" },
  limited: { tint: "#FFF4DE", dark: ["#3A2E17", "#2A2318"], barOnDark: "#EBB44F" },
  unclear: { tint: "#EEF2F8", dark: ["#1C2B4A", "#152140"], barOnDark: "#A9B7CF" },
  contradicts: { tint: "#FDECEE", dark: ["#431C2C", "#331626"], barOnDark: "#F58D93" },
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
