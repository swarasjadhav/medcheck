// What the Feed swipes through, in order.
const MYTH_AFTER = 2; // claims come first, then today's myth

/** Each claim, today's myth after the second one, then an end card. The myth's own claim would give the
 *  answer away, so it goes last. `myth` is the topic of today's myth, or null to leave it out.
 *  @param {any[]} claims @param {any} myth */
export function feedSlides(claims, myth = null) {
  const slides = [...claims.filter((t) => t !== myth), ...(myth ? [myth] : [])].map((topic) => ({ kind: "claim", topic }));
  if (myth) slides.splice(Math.min(MYTH_AFTER, slides.length - 1), 0, { kind: "myth" });
  return [...slides, { kind: "end" }];
}
