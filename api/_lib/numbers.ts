// Code check on numbers: a number in a summary has to be in the text it cites. AI models sometimes
// change or invent one, and no wording check catches that.
const WORDS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", hundred: "100", half: "50" };
const norm = (n: string) => String(Number(n.replace(/,/g, "")));
const NUM = /\d[\d,]*(?:\.\d+)?/g;

/** Every number in a text, in one form, with number words turned into digits. */
function numbersIn(text: string): Set<string> {
  const t = text.replace(/(\d)[\u2009\u00a0 ](?=\d{3}\b)/g, "$1").replace(/·/g, ".");
  const out = new Set((t.match(NUM) ?? []).map(norm));
  for (const w of t.toLowerCase().match(/[a-z]+/g) ?? []) if (WORDS[w]) out.add(WORDS[w]);
  return out;
}

/** Numbers in `text` that its sources (and the claim) don't have. A rounded number counts as there
 *  ("30%" for 29.8%), and so does a count of the sources ("3 trials"). Pure. */
export function strayNumbers(text: string, sources: string, claim = ""): string[] {
  const known = numbersIn(`${sources} ${claim}`);
  const values = [...known].map(Number);
  const t = text.replace(/\b\d{1,2}(?= (?:\w+ ){0,3}(?:studies|trials|reviews|sources|papers|websites|organizations)\b)/gi, "");
  return [...new Set(t.match(NUM) ?? [])].filter((raw) => {
    const n = Number(norm(raw));
    if (known.has(norm(raw))) return false;
    const places = (raw.split(".")[1] ?? "").length;
    return !values.some((v) => Number(v.toFixed(places)) === n || (n >= 100 && Math.abs(v - n) / n <= 0.01));
  });
}
