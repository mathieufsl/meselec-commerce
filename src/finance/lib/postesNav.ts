export const POSTES_SECTIONS = [
  { id: "clients", label: "Clients", to: "/finance/postes/clients" },
  { id: "virements", label: "Fournisseurs", to: "/finance/postes/virements" },
  { id: "social", label: "Social", to: "/finance/postes/social" },
  { id: "prelevements", label: "Prélèvements", to: "/finance/postes/prelevements" },
  { id: "cca", label: "CCA", to: "/finance/postes/cca" },
  { id: "tva", label: "TVA", to: "/finance/postes/tva" },
] as const;

export type PostesSectionId = (typeof POSTES_SECTIONS)[number]["id"];

export const POSTES_DEFAULT_HREF = POSTES_SECTIONS[0].to;

export function postesSectionFromPath(pathname: string): (typeof POSTES_SECTIONS)[number] | null {
  return POSTES_SECTIONS.find((s) => pathname === s.to || pathname.startsWith(`${s.to}/`)) ?? null;
}

export function isPostesPath(pathname: string): boolean {
  return pathname === "/finance/postes" || pathname.startsWith("/finance/postes/");
}
