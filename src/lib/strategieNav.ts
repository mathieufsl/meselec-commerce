/** Sections du modèle « Plan 2026-2032 » (ancres de public/strategie/plan-2026-2032.html). */
export const STRAT_SECTIONS = [
  { id: "s-syn", label: "Synthèse" },
  { id: "s-ind", label: "Indicateurs financiers" },
  { id: "s-exp", label: "Exploitation" },
  { id: "s-com", label: "Commerce" },
  { id: "s-dev", label: "Développement" },
  { id: "s-fin", label: "Finance" },
  { id: "s-fg", label: "Frais généraux" },
  { id: "s-suivi", label: "Trésorerie" },
  { id: "s-org", label: "Organigramme" },
  { id: "s-traj", label: "Trajectoire 6 ans" },
] as const;

export type StratSectionId = (typeof STRAT_SECTIONS)[number]["id"];

export function isStratSectionId(x: unknown): x is StratSectionId {
  return STRAT_SECTIONS.some((s) => s.id === x);
}

/** Section active d'après le hash de l'URL (#s-exp…) ; la première par défaut. */
export function stratSectionFromHash(hash: string): StratSectionId {
  const id = hash.replace(/^#/, "");
  return isStratSectionId(id) ? id : STRAT_SECTIONS[0].id;
}
