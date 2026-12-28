// The rules for "Add a claim": a person sends their name, a claim, the rating they'd give it and 1 to 3 links.
// Plain code, no AI and no network. The form uses it while someone types, and the server
// (api/submit-claim.ts) runs the same checks again, so they can't be skipped.
import { claimProblem } from "./claim-check.js";
import { noDashes } from "./no-dashes.js";
import { isTrustedLink, trustedSiteFor } from "./trusted-sites.js";

export const RATINGS = ["strong", "limited", "unclear", "contradicts"];
export const MAX_SOURCES = 3;
export const MAX_CLAIM = 200;
export const MAX_NOTE = 600;
export const MAX_NAME = 80;
export const MAX_SCHOOL = 120;

const tidy = (v) => noDashes(String(v ?? "").normalize("NFKC")).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ").replace(/\s+/g, " ").trim();

// Contact details, names and ages. Many people here are teens, so these never leave the form.
const PERSONAL =
  /\S+@\S+\.\w|(?:\+?\d[\s().-]*){10,}|(?:^|\s)@\w{2,}|\bmy name('s|’s| is)\b|\b(i live (at|in|on)|my (address|school|teacher|phone|number) is)\b|\bi('m|’m| am) \d{1,2}( years old)?\b/i;
export const hasPersonalDetails = (text) => PERSONAL.test(String(text ?? ""));
const LEAVE_OUT = "Please leave out names, ages, phone numbers, emails and other personal details.";

const DATABASES = [
  ["pubmed.ncbi.nlm.nih.gov", "PubMed"], ["pmc.ncbi.nlm.nih.gov", "PubMed Central"], ["ncbi.nlm.nih.gov", "NIH (NCBI)"],
  ["europepmc.org", "Europe PMC"], ["clinicaltrials.gov", "ClinicalTrials.gov"],
];

/** The study number in a PubMed link, or null. */
export function pmidFrom(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const path = u.hostname === "pubmed.ncbi.nlm.nih.gov" ? u.pathname : /^(www\.)?ncbi\.nlm\.nih\.gov$/.test(u.hostname) ? u.pathname.replace(/^\/pubmed(?=\/)/, "") : "";
  return /^\/(\d{1,9})\/?$/.exec(path)?.[1] ?? null;
}

/**
 * Checks one link. ok: { url, name } to use and who it's from. Otherwise a message on what to do.
 * A link counts as credible when it's on the same trusted list the rest of MedCheck uses.
 * @returns {{ ok: true, url: string, name: string } | { ok: false, message: string }}
 */
export function checkLink(raw) {
  let text = String(raw ?? "").trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  text = text.replace(/^http:\/\//i, "https://");
  let u;
  try { u = new URL(text); } catch { u = null; }
  if (!u || !u.hostname.includes(".") || text.length > 500) return { ok: false, message: "That doesn't look like a web link. Copy the whole address of the page." };
  u.hash = "";
  const url = u.toString();
  if (!isTrustedLink(url)) {
    return { ok: false, message: "We can't use this site as a source. Try a page from the CDC, NIH, WHO or Mayo Clinic, or a study on PubMed." };
  }
  const host = u.hostname.toLowerCase();
  const name = DATABASES.find(([d]) => host === d || host === `www.${d}`)?.[1] ?? trustedSiteFor(url)?.name ?? host;
  if (host === "pubmed.ncbi.nlm.nih.gov" && !pmidFrom(url)) return { ok: false, message: "Open one study on PubMed and copy that link. It ends in a number." };
  if (u.pathname === "/") return { ok: false, message: "That's the site's home page. Open the page about this claim and copy that link." };
  return { ok: true, url, name };
}

/**
 * Checks the whole form. errors has a message for each part that needs fixing; value is the tidied
 * form, or null while there are errors.
 */
export function checkAddClaim(raw) {
  const errors = {};
  const claim = tidy(raw?.claim);
  const note = tidy(raw?.note);
  const problem = claimProblem(claim);
  if (claim.length < 5 || problem) errors.claim = "Write the whole claim in one sentence, like \"Sugar makes kids hyperactive\".";
  else if (claim.length > MAX_CLAIM) errors.claim = `Please keep the claim under ${MAX_CLAIM} characters.`;
  else if (hasPersonalDetails(claim)) errors.claim = LEAVE_OUT;
  // The name is for the team only, so it can give volunteer hours. It is never published.
  const name = tidy(raw?.name);
  const school = tidy(raw?.school);
  if (!/^[\p{L}\p{M}][\p{L}\p{M}.'’ -]*$/u.test(name) || (name.match(/\p{L}/gu) || []).length < 2 || name.length > MAX_NAME) errors.name = "Write your first and last name.";
  if (school.length > MAX_SCHOOL || /\S+@\S+\.\w|https?:|(?:\d[\s().-]*){7,}/i.test(school)) errors.school = "Write only the name of your school or club.";
  if (!RATINGS.includes(raw?.rating)) errors.rating = "Pick the rating you think fits.";
  if (note.length > MAX_NOTE) errors.note = `Please keep this under ${MAX_NOTE} characters.`;
  else if (hasPersonalDetails(note)) errors.note = LEAVE_OUT;

  const links = (Array.isArray(raw?.links) ? raw.links : []).map((l) => String(l ?? "").trim()).filter(Boolean);
  const sources = [];
  for (const link of links.slice(0, MAX_SOURCES)) {
    const c = checkLink(link);
    if (!c.ok) errors.links = c.message;
    else if (!sources.some((s) => s.url === c.url)) sources.push({ url: c.url, name: c.name });
  }
  if (links.length > MAX_SOURCES) errors.links = `Add up to ${MAX_SOURCES} links.`;
  else if (!links.length) errors.links = "Add at least one link.";
  return { errors, value: Object.keys(errors).length ? null : { name, school, claim, rating: raw.rating, note, sources } };
}

// What someone has typed is kept in this browser tab, so signing in doesn't lose it.
const KEY = "medcheck-add-claim";
export const EMPTY_FORM = { name: "", school: "", claim: "", rating: "", note: "", links: [""] };
export function readForm() {
  try {
    const f = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return f && Array.isArray(f.links) ? { ...EMPTY_FORM, ...f } : EMPTY_FORM;
  } catch { return EMPTY_FORM; }
}
export function keepForm(form) {
  try { form ? sessionStorage.setItem(KEY, JSON.stringify(form)) : sessionStorage.removeItem(KEY); } catch { /* private mode: it just isn't kept */ }
}
/** Opens the form with a claim someone already typed in Fact Check. */
export const startForm = (claim) => { if (claim?.trim()) keepForm({ ...readForm(), claim: claim.trim().slice(0, MAX_CLAIM) }); };
