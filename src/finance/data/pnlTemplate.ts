import { PNL_DETAILED_CHARGE_LINES } from "@/finance/data/pnlAccountLines";
import { addMonthsKey } from "@/finance/lib/format";

/**
 * Mois auxquels correspondent les tableaux `plannedMonthly` du template CSV
 * (juin → décembre 2026). Ne pas élargir sans réaligner les budgets.
 */
export const PNL_PLANNED_BUDGET_MONTHS = [
  "2026-06",
  "2026-07",
  "2026-08",
  "2026-09",
  "2026-10",
  "2026-11",
  "2026-12",
] as const;

export type PnLMonthKey = string;

export type FiscalYearSettings = {
  fiscalYearStart?: string;
  fiscalYearEnd?: string;
};

/** Génère les mois d’exercice entre début et fin inclus. */
export function getPnlBudgetMonths(settings?: FiscalYearSettings | null): string[] {
  const start = settings?.fiscalYearStart || "2026-01";
  const end = settings?.fiscalYearEnd || "2026-12";
  if (!/^\d{4}-\d{2}$/.test(start) || !/^\d{4}-\d{2}$/.test(end) || start > end) {
    return [...PNL_PLANNED_BUDGET_MONTHS];
  }
  const out: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 36) {
    out.push(cursor);
    cursor = addMonthsKey(cursor, 1);
    guard += 1;
  }
  return out.length ? out : [...PNL_PLANNED_BUDGET_MONTHS];
}

/** @deprecated Préférer getPnlBudgetMonths(store.settings). Conservé pour imports existants. */
export const PNL_BUDGET_MONTHS = getPnlBudgetMonths({
  fiscalYearStart: "2026-01",
  fiscalYearEnd: "2026-12",
});

export type PnLLineKind = "section" | "subtotal" | "detail" | "kpi";

export type PnLLineDefinition = {
  id: string;
  label: string;
  kind: PnLLineKind;
  section: string;
  level: number;
  /** Catégorie pilotage (Coûts directs, Frais généraux, …). */
  category?: string;
  /** Numéro de compte affiché (Pennylane). */
  accountNumber?: string;
  /** Classe comptable (60–65) pour regroupement. */
  accountingClass?: number;
  /** Préfixes de comptes Pennylane (numéro) pour le réalisé. */
  accountPrefixes?: string[];
  /** Somme des ids enfants (lignes agrégées sans compte direct). */
  sumOf?: string[];
  /** Budget mensuel (7 mois juin–déc). */
  plannedMonthly?: number[];
  bold?: boolean;
};

/** Structure P&L - charges EP & tertiaire (budget prévu issu du CSV). */
export const PNL_LINE_DEFINITIONS: PnLLineDefinition[] = [
  { id: "section_resultat", label: "RÉSULTAT", kind: "section", section: "resultat", level: 0 },
  {
    id: "produit",
    label: "PRODUIT",
    kind: "kpi",
    section: "resultat",
    level: 1,
    sumOf: ["total_produits"],
    plannedMonthly: [133317, 136400, 135900, 135900, 135900, 135900, 135900],
    bold: true,
  },
  {
    id: "charges",
    label: "CHARGES",
    kind: "kpi",
    section: "resultat",
    level: 1,
    sumOf: ["total_charges_exploitation"],
    plannedMonthly: [144136, 144336, 123598, 141836, 141836, 141836, 141836],
    bold: true,
  },
  {
    id: "resultat_avant_is",
    label: "RÉSULTAT AVANT IS",
    kind: "kpi",
    section: "resultat",
    level: 1,
    sumOf: ["produit", "charges_neg"],
    plannedMonthly: [7514, 7314, 28052, 9814, 9814, 9814, 9814],
    bold: true,
  },

  {
    id: "section_produits",
    label: "PRODUITS D'EXPLOITATION",
    kind: "section",
    section: "produits",
    level: 0,
  },
  {
    id: "p706000",
    label: "Prestations de services (autres)",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Prestations",
    accountNumber: "706000000",
    accountPrefixes: ["706000000", "706000"],
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "p706002",
    label: "Éclairage public",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Éclairage public",
    accountNumber: "706002000",
    accountPrefixes: ["706002000", "706002"],
    plannedMonthly: [70000, 55000, 55000, 55000, 55000, 55000, 55000],
  },
  {
    id: "p706001",
    label: "Tertiaire",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Tertiaire",
    accountNumber: "706001000",
    accountPrefixes: ["706001000", "706001"],
    plannedMonthly: [15000, 30000, 30000, 30000, 30000, 30000, 30000],
  },
  {
    id: "p707010",
    label: "PVM Éclairage public",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Éclairage public",
    accountNumber: "707010000",
    accountPrefixes: ["707010000", "707010"],
    plannedMonthly: [5000, 5000, 5000, 5000, 5000, 5000, 5000],
  },
  {
    id: "p707020",
    label: "PVM Tertiaire",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Tertiaire",
    accountNumber: "707020000",
    accountPrefixes: ["707020000", "707020"],
    plannedMonthly: [40000, 40000, 40000, 40000, 40000, 40000, 40000],
  },
  {
    id: "p708800",
    label: "Autres produits d'activités annexes",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Formation",
    accountNumber: "708800000",
    accountPrefixes: ["708800000", "708800"],
    plannedMonthly: [0, 3500, 3500, 3500, 3500, 3500, 3500],
  },
  {
    id: "ca_soustraitance",
    label: "CA Sous-traitance",
    kind: "detail",
    section: "produits",
    level: 1,
    accountPrefixes: ["7081", "7082", "7083", "7084", "7085", "7086", "7087", "7091"],
    plannedMonthly: [1650, 1650, 1650, 1650, 1650, 1650, 1650],
  },
  {
    id: "subventions_exploitation",
    label: "Subventions d'exploitation",
    kind: "detail",
    section: "produits",
    level: 1,
    category: "Subventions d'exploitation",
    sumOf: ["p740000", "p740100", "p740200", "p740300", "p740400", "p740500"],
    plannedMonthly: [1667, 1250, 750, 750, 750, 750, 750],
    bold: true,
  },
  {
    id: "p740000",
    label: "↳ Subventions d'exploitation (Autres)",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740000000",
    accountPrefixes: ["740000000"],
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "p740100",
    label: "↳ BAH Amadou Oury",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740100000",
    accountPrefixes: ["740100000", "740100"],
    plannedMonthly: [417, 417, 417, 417, 417, 417, 417],
  },
  {
    id: "p740200",
    label: "↳ DIALLO Mamadou Saliou",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740200000",
    accountPrefixes: ["740200000", "740200"],
    plannedMonthly: [417, 417, 417, 417, 417, 417, 417],
  },
  {
    id: "p740300",
    label: "↳ DRAME Souleymane",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740300000",
    accountPrefixes: ["740300000", "740300"],
    plannedMonthly: [417, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "p740400",
    label: "↳ PERINA Luka",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740400000",
    accountPrefixes: ["740400000", "740400"],
    plannedMonthly: [416, 416, 333, 333, 333, 333, 333],
  },
  {
    id: "p740500",
    label: "↳ MARDINLI OMAR",
    kind: "detail",
    section: "produits",
    level: 2,
    category: "Subventions d'exploitation",
    accountNumber: "740500000",
    accountPrefixes: ["740500000", "740500"],
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "autres_produits",
    label: "Autres produits (classe 75)",
    kind: "detail",
    section: "produits",
    level: 1,
    accountPrefixes: ["75"],
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "autres_produits_non_mappes",
    label: "Autres produits Pennylane (non mappés)",
    kind: "detail",
    section: "produits",
    level: 1,
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "total_produits",
    label: "TOTAL PRODUITS D'EXPLOITATION",
    kind: "subtotal",
    section: "produits",
    level: 1,
    sumOf: [
      "p706000",
      "p706002",
      "p706001",
      "p707010",
      "p707020",
      "p708800",
      "ca_soustraitance",
      "subventions_exploitation",
      "autres_produits",
      "autres_produits_non_mappes",
    ],
    plannedMonthly: [133317, 136400, 135900, 135900, 135900, 135900, 135900],
    bold: true,
  },

  {
    id: "section_charges",
    label: "CHARGES D'EXPLOITATION",
    kind: "section",
    section: "charges",
    level: 0,
  },
  {
    id: "charges_fixes",
    label: "Charges fixes",
    kind: "detail",
    section: "charges",
    level: 1,
    sumOf: [
      "c612210",
      "c613200",
      "c613500",
      "c615510",
      "c615600",
      "c616000",
      "c618500",
      "c622500",
      "c622800",
      "c645100",
      "c645200",
      "c645300",
      "c647000",
      "c647500",
      "c651100",
    ],
    plannedMonthly: [103698, 103698, 82960, 101198, 101198, 101198, 101198],
  },
  {
    id: "charges_variables",
    label: "Charges variables",
    kind: "detail",
    section: "charges",
    level: 1,
    sumOf: [
      "c601",
      "c604",
      "c604100",
      "c604200",
      "c606100",
      "c606140",
      "c606300",
      "c606310",
      "c606400",
      "c608100",
      "c614000",
      "c615500",
      "c621000",
      "c622200",
      "c622600",
      "c62811",
      "c623100",
      "c623400",
      "c623600",
      "c623800",
      "c625100",
      "c625700",
      "c626000",
      "c627000",
      "c628100",
      "c628400",
      "c633300",
      "c635110",
      "c635800",
      "c641100",
      "c641400",
    ],
    plannedMonthly: [40438, 40638, 40638, 40638, 40638, 40638, 40638],
  },
  {
    id: "autres_charges_non_mappees",
    label: "Autres charges Pennylane (non mappées)",
    kind: "detail",
    section: "charges",
    level: 1,
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "total_charges_exploitation",
    label: "TOTAL CHARGES D'EXPLOITATION",
    kind: "subtotal",
    section: "charges",
    level: 1,
    sumOf: ["charges_fixes", "charges_variables", "autres_charges_non_mappees"],
    plannedMonthly: [144136, 144336, 123598, 141836, 141836, 141836, 141836],
    bold: true,
  },

  ...PNL_DETAILED_CHARGE_LINES,

  {
    id: "section_structure",
    label: "COÛT DE STRUCTURE",
    kind: "section",
    section: "structure",
    level: 0,
  },
  {
    id: "struct_loyers",
    label: "Loyers & charges locatives",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c613200", "c614000"],
    plannedMonthly: [2775, 2775, 2775, 2775, 2775, 2775, 2775],
  },
  {
    id: "struct_vehicules",
    label: "Véhicules (crédit-bail, locations, assurance)",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c612210", "c613500", "c615510", "c616000"],
    plannedMonthly: [9408, 9408, 9408, 9408, 9408, 9408, 9408],
  },
  {
    id: "struct_honoraires",
    label: "Honoraires & management fees",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c622600", "c62811"],
    plannedMonthly: [10200, 10200, 10200, 10200, 10200, 10200, 10200],
  },
  {
    id: "struct_personnel",
    label: "Charges de personnel (masse salariale)",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c641100", "c645100", "c645200", "c645300", "c647000", "c647500"],
    plannedMonthly: [53430, 53430, 35192, 53430, 53430, 53430, 53430],
  },
  {
    id: "struct_impots",
    label: "Impôts, taxes et formation",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c633300", "c635110"],
    plannedMonthly: [185, 185, 185, 185, 185, 185, 185],
  },
  {
    id: "struct_redevances",
    label: "Redevances",
    kind: "detail",
    section: "structure",
    level: 1,
    sumOf: ["c651100"],
    plannedMonthly: [1560, 1560, 1560, 1560, 1560, 1560, 1560],
  },
  {
    id: "total_structure",
    label: "TOTAL COÛT DE STRUCTURE",
    kind: "subtotal",
    section: "structure",
    level: 1,
    sumOf: [
      "struct_loyers",
      "struct_vehicules",
      "struct_honoraires",
      "struct_personnel",
      "struct_impots",
      "struct_redevances",
    ],
    plannedMonthly: [78308, 78308, 60070, 78308, 78308, 78308, 78308],
    bold: true,
  },

  /** Ligne technique : charges en négatif pour le calcul résultat. */
  {
    id: "charges_neg",
    label: "CHARGES (négatif)",
    kind: "kpi",
    section: "resultat",
    level: 2,
    sumOf: ["total_charges_exploitation"],
  },
];

export function pnlMonthLabel(monthKey: string): string {
  const known: Record<string, string> = {
    "2026-06": "juin-26",
    "2026-07": "juil.-26",
    "2026-08": "août-26",
    "2026-09": "sept.-26",
    "2026-10": "oct.-26",
    "2026-11": "nov.-26",
    "2026-12": "déc.-26",
  };
  if (known[monthKey]) return known[monthKey];
  const [y, m] = monthKey.split("-");
  const names = [
    "janv.",
    "févr.",
    "mars",
    "avr.",
    "mai",
    "juin",
    "juil.",
    "août",
    "sept.",
    "oct.",
    "nov.",
    "déc.",
  ];
  const mi = Number(m) - 1;
  if (!y || mi < 0 || mi > 11) return monthKey;
  return `${names[mi]}-${y.slice(2)}`;
}

/** @deprecated Prefer pnlMonthLabel — kept for existing imports. */
export const PNL_MONTH_LABELS: Record<string, string> = new Proxy(
  {},
  { get: (_t, prop: string) => pnlMonthLabel(prop) },
);
