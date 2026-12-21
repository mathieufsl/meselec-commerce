import {
  ANALYTIQUE_SECTIONS,
  isAnalytiquePath,
  analytiqueSectionFromPath,
} from "@/finance/lib/analytiqueNav";
import { POSTES_SECTIONS, isPostesPath, postesSectionFromPath } from "@/finance/lib/postesNav";

export type DafBreadcrumbItem = {
  label: string;
  to?: string;
};

const TOP_LEVEL: Array<{ match: (pathname: string) => boolean; label: string; to: string }> = [
  { match: (p) => p === "/finance" || p === "/finance/", label: "Accueil", to: "/finance" },
  {
    match: (p) => p === "/finance/tresorerie" || p.startsWith("/finance/tresorerie/"),
    label: "Gestion tréso",
    to: "/finance/tresorerie",
  },
  {
    match: (p) => p === "/finance/chantiers" || p.startsWith("/finance/chantiers/"),
    label: "Chantiers",
    to: "/finance/chantiers",
  },
  {
    match: (p) => p === "/finance/reglages" || p.startsWith("/admin/"),
    label: "Réglages",
    to: "/finance/reglages",
  },
];

export function buildDafBreadcrumb(pathname: string): DafBreadcrumbItem[] {
  const crumbs: DafBreadcrumbItem[] = [{ label: "Accueil", to: "/finance" }];

  if (pathname === "/finance" || pathname === "/finance/") {
    return [{ label: "Accueil" }];
  }

  if (isPostesPath(pathname)) {
    crumbs.push({ label: "Factures", to: POSTES_SECTIONS[0].to });
    const section = postesSectionFromPath(pathname);
    if (section) crumbs.push({ label: section.label });
    return crumbs;
  }

  if (pathname === "/finance/situation" || pathname.startsWith("/finance/situation/")) {
    crumbs.push({ label: "Analyses", to: "/finance/situation" });
    crumbs.push({ label: "Situation" });
    return crumbs;
  }

  if (pathname === "/finance/forecast" || pathname.startsWith("/finance/forecast/")) {
    crumbs.push({ label: "Analyses", to: "/finance/situation" });
    crumbs.push({ label: "Prévisions" });
    return crumbs;
  }

  if (isAnalytiquePath(pathname)) {
    crumbs.push({ label: "Analyses", to: ANALYTIQUE_SECTIONS[0].to });
    const section = analytiqueSectionFromPath(pathname);
    if (section) crumbs.push({ label: section.label });
    return crumbs;
  }

  const top = TOP_LEVEL.find((item) => item.match(pathname));
  if (top) {
    crumbs.push({ label: top.label });
    return crumbs;
  }

  return crumbs;
}
