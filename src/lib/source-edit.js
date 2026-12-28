// Changing a claim's sources in Review: what a team member typed, and what gets saved.
// Plain code, no AI and no network. PubMed details come from api/check-sources.ts.
import { isTrustedLink, trustedSiteFor } from "./trusted-sites.js";

/** @typedef {{ title: string, publisher?: string | null, year?: number | null, url: string, pmid?: string | null, study_type?: string | null }} Source */

export const MAX_SOURCES = 10;
const DATABASES = { "europepmc.org": "Europe PMC", "clinicaltrials.gov": "ClinicalTrials.gov", "pmc.ncbi.nlm.nih.gov": "PubMed Central" };

/**
 * Reads what someone typed: a PubMed link or number, or a page on a trusted health site.
 * @param {string} raw @returns {{ pmid: string } | { url: string, publisher: string } | { error: string }}
 */
export function readSourceInput(raw) {
  const text = String(raw ?? "").trim();
  const number = /^(?:pmid:?\s*)?(\d{1,9})$/i.exec(text);
  if (number) return { pmid: number[1] };
  let u = null;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`); } catch { /* handled below */ }
  if (!u || !u.hostname.includes(".")) return { error: "Paste a PubMed link or number, or a link to a trusted health site." };
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (!isTrustedLink(u.href)) return { error: "That site isn't on MedCheck's trusted list. Use PubMed, or a site like the CDC, NIH, WHO or Mayo Clinic." };
  if (host === "pubmed.ncbi.nlm.nih.gov") {
    const pmid = /^\/(\d{1,9})\/?$/.exec(u.pathname)?.[1];
    return pmid ? { pmid } : { error: "Open one study on PubMed and copy that link. It ends in a number." };
  }
  if (u.pathname === "/") return { error: "That's the site's home page. Open the page about this claim and copy that link." };
  u.hash = "";
  return { url: u.href, publisher: DATABASES[host] ?? trustedSiteFor(u.href)?.name ?? host };
}

/** A study from the PubMed lookup, as a source. @param {any} r @returns {Source} */
export const sourceFromPubMed = (r) => ({ title: r.title, publisher: r.journal || null, year: r.year ?? null, url: r.url, pmid: r.pmid, study_type: r.study_type || null });

/** Adds a source at the top, or says why it can't be added.
 * @param {Source[]} sources @param {Source} s @returns {{ sources: Source[] } | { error: string }} */
export function addSource(sources, s) {
  if (sources.some((x) => x.url === s.url || (s.pmid && x.pmid === s.pmid))) return { error: "That source is already on the list." };
  if (sources.length >= MAX_SOURCES) return { error: `A claim can have up to ${MAX_SOURCES} sources. Remove one first.` };
  return { sources: [s, ...sources] };
}

/** A claim's saved sources in order, with only the parts a draft keeps. @param {any[]} sources @returns {Source[]} */
export const orderedSources = (sources) => (sources || []).slice().sort((a, b) => a.position - b.position)
  .map(({ title, publisher, year, url, pmid, study_type }) => ({ title, publisher, year, url, pmid, study_type }));
