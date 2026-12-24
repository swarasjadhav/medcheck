// The credible health websites MedCheck may show and read, shared by the app and the server
// (api/_lib/sites.ts). Edit this list to add or remove a site. Use the bare domain, no https://.
// A domain also covers its subdomains (cdc.gov covers www.cdc.gov). Plain ASCII only.
//
// via: "api" = read through a free official web service; "search" = found by the web search
// (api/_lib/websearch.ts), which only keeps results from this list.
export const TRUSTED_SITES = [
  { domain: "medlineplus.gov", name: "MedlinePlus", via: "api" },
  { domain: "cdc.gov", name: "CDC", via: "search" },
  { domain: "nih.gov", name: "NIH", via: "search" },
  { domain: "cancer.gov", name: "National Cancer Institute", via: "search" },
  { domain: "who.int", name: "WHO", via: "search" },
  { domain: "fda.gov", name: "FDA", via: "search" },
  { domain: "nutrition.gov", name: "Nutrition.gov (USDA)", via: "search" },
  { domain: "mayoclinic.org", name: "Mayo Clinic", via: "search" },
  { domain: "clevelandclinic.org", name: "Cleveland Clinic", via: "search" },
  { domain: "hopkinsmedicine.org", name: "Johns Hopkins Medicine", via: "search" },
  { domain: "health.harvard.edu", name: "Harvard Health", via: "search" },
  { domain: "hsph.harvard.edu", name: "Harvard School of Public Health", via: "search" },
  { domain: "nhs.uk", name: "NHS", via: "search" },
  { domain: "cochrane.org", name: "Cochrane", via: "search" },
  { domain: "heart.org", name: "American Heart Association", via: "search" },
  { domain: "aad.org", name: "American Academy of Dermatology", via: "search" },
  { domain: "healthychildren.org", name: "American Academy of Pediatrics", via: "search" },
  { domain: "kidshealth.org", name: "Nemours KidsHealth", via: "search" },
  { domain: "mouthhealthy.org", name: "American Dental Association", via: "search" },
];

// The research databases MedCheck's own code searches.
const DATABASE_HOSTS = ["medlineplus.gov", "pubmed.ncbi.nlm.nih.gov", "europepmc.org", "clinicaltrials.gov"];

/** The trusted site an https link belongs to, or null. Look-alike letters, ports and logins are refused. Pure. */
export function trustedSiteFor(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  return TRUSTED_SITES.find((s) => host === s.domain || host.endsWith(`.${s.domain}`)) ?? null;
}

/** True for a link the app may show: a research database or a trusted health website. Pure. */
export function isTrustedLink(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  if (DATABASE_HOSTS.includes(host) || DATABASE_HOSTS.some((h) => host === `www.${h}`)) return true;
  return Boolean(trustedSiteFor(url));
}
