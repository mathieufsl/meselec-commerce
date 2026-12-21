/** Modules DAF avec droit lecteur / éditeur. */

export const DAF_MODULES = [
  { id: "tresorerie", label: "Gestion tréso", paths: ["/finance/tresorerie"] },
  { id: "chantiers", label: "Chantiers", paths: ["/finance/chantiers"] },
  { id: "postes", label: "Factures & charges", paths: ["/finance/postes"] },
  {
    id: "analyses",
    label: "Analyses",
    paths: ["/finance/situation", "/finance/forecast", "/finance/analytique"],
  },
  { id: "admin", label: "Réglages", paths: ["/finance/reglages"] },
] as const;

export type DafModuleId = (typeof DAF_MODULES)[number]["id"];
export type DafModuleLevel = "none" | "reader" | "editor";

export type DafModuleGrants = Record<DafModuleId, DafModuleLevel>;

export type DafGrants = {
  hasAccess: boolean;
  isAdmin: boolean;
  modules: DafModuleGrants;
};

export const DAF_MODULE_LEVEL_LABEL: Record<DafModuleLevel, string> = {
  none: "Aucun",
  reader: "Lecteur",
  editor: "Éditeur",
};

export function emptyModuleGrants(level: DafModuleLevel = "none"): DafModuleGrants {
  return {
    tresorerie: level,
    chantiers: level,
    postes: level,
    analyses: level,
    admin: level,
  };
}

export function normalizeModuleGrants(raw: unknown): DafModuleGrants {
  const base = emptyModuleGrants("none");
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  for (const m of DAF_MODULES) {
    const v = obj[m.id];
    if (v === "reader" || v === "editor" || v === "none") base[m.id] = v;
  }
  return base;
}

export function moduleForPath(pathname: string): DafModuleId | null {
  if (pathname === "/finance" || pathname === "/finance/") return null; // Accueil : tout compte DAF
  for (const m of DAF_MODULES) {
    for (const p of m.paths) {
      if (pathname === p || pathname.startsWith(`${p}/`)) return m.id;
    }
  }
  return null;
}

export function canReadModule(grants: DafGrants | null | undefined, module: DafModuleId): boolean {
  if (!grants?.hasAccess) return false;
  if (grants.isAdmin) return true;
  const level = grants.modules[module] ?? "none";
  return level === "reader" || level === "editor";
}

export function canWriteModule(grants: DafGrants | null | undefined, module: DafModuleId): boolean {
  if (!grants?.hasAccess) return false;
  if (grants.isAdmin) return true;
  return (grants.modules[module] ?? "none") === "editor";
}
