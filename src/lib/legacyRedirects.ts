/**
 * Redirections des anciennes adresses vers l'appli fusionnée.
 * - RMSCom servait ses pages à la racine (/appels-offres, /veille, …) : elles passent sous /commerce.
 * - RMSFin servait les siennes à la racine de son domaine : si un jour ce domaine pointe ici,
 *   /tresorerie, /chantiers, … passent sous /finance.
 */
const COMMERCE_PREFIXES = [
  "appels-offres",
  "veille",
  "ce",
  "catalogues",
  "fournisseurs",
  "prospection",
];
const FINANCE_PREFIXES = [
  "tresorerie",
  "chantiers",
  "postes",
  "analytique",
  "situation",
  "forecast",
  "briefing",
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === `/${prefix}` || pathname.startsWith(`/${prefix}/`);
}

export function legacyRedirectTarget(pathname: string): string | null {
  for (const p of COMMERCE_PREFIXES) {
    if (matchesPrefix(pathname, p)) return `/commerce${pathname}`;
  }
  for (const p of FINANCE_PREFIXES) {
    if (matchesPrefix(pathname, p)) return `/finance${pathname}`;
  }
  if (pathname === "/reglages") return "/finance/reglages";
  return null;
}

export function legacyRedirectHref(pathname: string, searchStr = "", hash = ""): string | null {
  const target = legacyRedirectTarget(pathname);
  if (!target) return null;
  const search = searchStr && !searchStr.startsWith("?") ? `?${searchStr}` : searchStr;
  return `${target}${search}${hash ? `#${hash.replace(/^#/, "")}` : ""}`;
}
