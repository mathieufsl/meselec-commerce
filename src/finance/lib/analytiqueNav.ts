export const ANALYTIQUE_SECTIONS = [
  { id: "budget", label: "Budget P&L", to: "/finance/analytique/budget" },
  { id: "pnl-tcd", label: "Résultat", to: "/finance/analytique/pnl-tcd" },
  { id: "treso-tcd", label: "Trésorerie", to: "/finance/analytique/treso-tcd" },
  { id: "atterrissage", label: "Atterrissage", to: "/finance/analytique/atterrissage" },
  { id: "simulation", label: "Simulation", to: "/finance/analytique/simulation" },
] as const;

export type AnalytiqueSectionId = (typeof ANALYTIQUE_SECTIONS)[number]["id"];

export const ANALYTIQUE_DEFAULT_HREF = ANALYTIQUE_SECTIONS[0].to;

export function analytiqueSectionFromPath(
  pathname: string,
): (typeof ANALYTIQUE_SECTIONS)[number] | null {
  return (
    ANALYTIQUE_SECTIONS.find((s) => pathname === s.to || pathname.startsWith(`${s.to}/`)) ?? null
  );
}

export function isAnalytiquePath(pathname: string): boolean {
  return pathname === "/finance/analytique" || pathname.startsWith("/finance/analytique/");
}

export const ANALYTIQUE_PAGE_TITLES: Record<AnalytiqueSectionId, string> = {
  budget: "Budget",
  "pnl-tcd": "Résultat par catégorie",
  "treso-tcd": "Trésorerie par nature",
  atterrissage: "Atterrissage",
  simulation: "Simulation",
};
