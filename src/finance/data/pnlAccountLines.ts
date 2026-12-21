import type { PnLLineDefinition } from "@/finance/data/pnlTemplate";

const ZERO_BUDGET = [0, 0, 0, 0, 0, 0, 0] as const;

function acct(
  id: string,
  accountNumber: string,
  label: string,
  category: string,
  level: number,
  accountingClass: number,
  options?: {
    accountPrefixes?: string[];
    sumOf?: string[];
    plannedMonthly?: readonly number[];
    bold?: boolean;
  },
): PnLLineDefinition {
  const normalized = accountNumber.replace(/\D/g, "");
  const prefixes = options?.accountPrefixes ?? [normalized];
  return {
    id,
    label,
    kind: "detail",
    section: "detail",
    level,
    category,
    accountNumber,
    accountingClass,
    // Parents agrégés : préfixe exact uniquement (secours si pas de sous-comptes auxiliaires).
    accountPrefixes: options?.sumOf ? [normalized] : prefixes,
    ...(options?.sumOf ? { sumOf: options.sumOf } : {}),
    ...(options?.plannedMonthly ? { plannedMonthly: [...options.plannedMonthly] } : {}),
    ...(options?.bold != null ? { bold: options.bold } : {}),
  };
}

function classSubtotal(classNum: number, sumOf: string[]): PnLLineDefinition {
  return {
    id: `st_class_${classNum}`,
    label: `SOUS-TOTAL Classe ${classNum}`,
    kind: "subtotal",
    section: "detail",
    level: 0,
    accountingClass: classNum,
    sumOf,
    bold: true,
  };
}

/** Comptes détaillés classes 60–65 - mapping Pennylane / budget P&L. */
export const PNL_CLASS_60_LINES: PnLLineDefinition[] = [
  acct("c601", "601000000", "Achats matières & fournitures", "Coûts directs", 1, 60, {
    plannedMonthly: [9000, 9000, 9000, 9000, 9000, 9000, 9000],
  }),
  acct("c604", "604000000", "Achats prestations de services", "Coûts directs", 1, 60, {
    sumOf: ["c604010", "c604011", "c604030", "c604040", "c604020", "c604060", "c604050", "c604070"],
    plannedMonthly: [25390, 25390, 22890, 22890, 22890, 22890, 22890],
  }),
  acct("c604010", "60401000", "↳ CISSE LAGANE 1", "Coûts directs", 2, 60, {
    accountPrefixes: ["60401000", "604010000"],
  }),
  acct("c604011", "60401100", "↳ CISSE LAGANE 2", "Coûts directs", 2, 60, {
    accountPrefixes: ["60401100", "604011000"],
  }),
  acct("c604030", "60403000", "↳ RIDA BOULTAME", "Coûts directs", 2, 60, {
    accountPrefixes: ["60403000", "604030000"],
  }),
  acct("c604040", "60404000", "↳ URBILIGHT", "Coûts directs", 2, 60, {
    accountPrefixes: ["60404000", "604040000"],
  }),
  acct("c604020", "60402000", "↳ MATHIEU FAESSEL", "Coûts directs", 2, 60, {
    accountPrefixes: ["60402000", "604020000"],
  }),
  acct("c604060", "60406000", "↳ SAID RAHMANI", "Coûts directs", 2, 60, {
    accountPrefixes: ["60406000", "604060000"],
  }),
  acct("c604050", "60405000", "↳ EURL BOULBEN", "Coûts directs", 2, 60, {
    accountPrefixes: ["60405000", "604050000"],
  }),
  acct("c604070", "60407000", "↳ Autre / non catégorisé", "Coûts directs", 2, 60, {
    accountPrefixes: ["60407000", "604070000"],
  }),
  acct("c604100", "604100000", "Prestation sous-traitance", "Coûts directs", 1, 60, {
    sumOf: ["c604110", "c604120", "c604130", "c604140", "c604150"],
  }),
  acct("c604110", "604110000", "↳ VISION BATISSEUR", "Coûts directs", 2, 60),
  acct("c604120", "604120000", "↳ ELEXIYOM 1", "Coûts directs", 2, 60),
  acct("c604130", "604130000", "↳ ELEXIYOM 2", "Coûts directs", 2, 60),
  acct("c604140", "604140000", "↳ ELEXIYOM 3", "Coûts directs", 2, 60),
  acct("c604150", "604150000", "↳ AUTRE", "Coûts directs", 2, 60),
  acct("c604200", "604200000", "Prestation autoliquide", "Coûts directs", 1, 60),
  acct("c606100", "606100000", "Fournitures eau, énergie", "Frais généraux", 1, 60, {
    plannedMonthly: [230, 230, 230, 230, 230, 230, 230],
  }),
  acct("c606140", "606140000", "Carburant", "Coûts directs", 1, 60, {
    sumOf: ["c606141", "c606142", "c606143"],
    plannedMonthly: [6750, 6950, 6950, 6950, 6950, 6950, 6950],
  }),
  acct("c606141", "606141000", "↳ Éclairage Public", "Coûts directs", 2, 60),
  acct("c606142", "606142000", "↳ Tertiaire", "Coûts directs", 2, 60),
  acct("c606143", "606143000", "↳ Siège", "Coûts directs", 2, 60),
  acct("c606300", "606300000", "Fournitures entretien & petit équipement", "Outillage", 1, 60, {
    plannedMonthly: [1000, 1000, 1000, 1000, 1000, 1000, 1000],
  }),
  acct("c606310", "606310000", "Vêtements de travail", "Outillage", 1, 60, {
    plannedMonthly: [750, 750, 750, 750, 750, 750, 750],
  }),
  acct("c606400", "606400000", "Fournitures administratives", "Frais généraux", 1, 60, {
    plannedMonthly: [165, 165, 165, 165, 165, 165, 165],
  }),
  acct("c608100", "608100000", "Frais de décharges", "Coûts directs", 1, 60, {
    plannedMonthly: [210, 210, 210, 210, 210, 210, 210],
  }),
];

export const PNL_CLASS_61_LINES: PnLLineDefinition[] = [
  acct(
    "c612210",
    "612210000",
    "Crédit bail Jeep Wrangler 60 mois",
    "Frais de direction exploitation",
    1,
    61,
    {
      plannedMonthly: [1658, 1658, 1658, 1658, 1658, 1658, 1658],
    },
  ),
  acct("c613200", "613200000", "Locations immobilières", "Frais généraux", 1, 61, {
    sumOf: ["c613210"],
    plannedMonthly: [2600, 2600, 2600, 2600, 2600, 2600, 2600],
  }),
  acct("c613210", "613210000", "↳ SCI REFT", "Frais généraux", 2, 61),
  acct("c613500", "613500000", "Locations mobilières", "Frais généraux", 1, 61, {
    plannedMonthly: [7000, 7000, 7000, 7000, 7000, 7000, 7000],
  }),
  acct("c614000", "614000000", "Charges locatives et copropriété", "Frais généraux", 1, 61, {
    sumOf: ["c614100"],
    plannedMonthly: [175, 175, 175, 175, 175, 175, 175],
  }),
  acct("c614100", "614100000", "↳ SCI REFT", "Frais généraux", 2, 61),
  acct(
    "c615500",
    "615500000",
    "Entretien réparations biens mobiliers",
    "Frais de direction exploitation",
    1,
    61,
    {
      plannedMonthly: [69, 69, 69, 69, 69, 69, 69],
    },
  ),
  acct("c615510", "615510000", "Entretien véhicules", "Frais de direction exploitation", 1, 61, {
    plannedMonthly: [3000, 3000, 3000, 3000, 3000, 3000, 3000],
  }),
  acct("c615600", "615600000", "Maintenance", "Frais de direction exploitation", 1, 61),
  acct("c616000", "616000000", "Primes d'assurances", "Frais généraux", 1, 61, {
    sumOf: ["c616010", "c616020", "c616030", "c616040", "c616050", "c616060"],
    plannedMonthly: [750, 750, 750, 750, 750, 750, 750],
  }),
  acct("c616010", "616010000", "↳ GENERALI", "Frais généraux", 2, 61),
  acct("c616020", "616020000", "↳ ALLIANZ", "Frais généraux", 2, 61),
  acct("c616030", "616030000", "↳ AXA", "Frais généraux", 2, 61),
  acct("c616040", "616040000", "↳ VIATELEASE", "Frais généraux", 2, 61),
  acct("c616050", "616050000", "↳ APRIL", "Frais généraux", 2, 61),
  acct("c616060", "616060000", "↳ Autre / non catégorisé", "Frais généraux", 2, 61),
  acct("c618500", "618500000", "Frais colloques, séminaires", "Frais généraux", 1, 61),
];

export const PNL_CLASS_62_LINES: PnLLineDefinition[] = [
  acct("c621000", "621000000", "Personnel extérieur à l'entreprise", "Coûts directs", 1, 62),
  acct("c622200", "622200000", "Commissions et courtages sur ventes", "Frais généraux", 1, 62),
  acct("c622500", "622500000", "Rémunérations d'affacturage", "Frais généraux", 1, 62, {
    plannedMonthly: [1485, 1485, 1485, 1485, 1485, 1485, 1485],
  }),
  acct("c622600", "622600000", "Honoraires", "Frais généraux", 1, 62, {
    sumOf: [
      "c622601",
      "c622602",
      "c622603",
      "c622604",
      "c622605",
      "c622606",
      "c622607",
      "c622608",
      "c622609",
    ],
    plannedMonthly: [5400, 5400, 5400, 5400, 5400, 5400, 5400],
  }),
  acct("c622601", "622601000", "↳ MIALY", "Frais généraux", 2, 62),
  acct("c622602", "622602000", "↳ EXACO", "Frais généraux", 2, 62),
  acct("c622603", "622603000", "↳ EVODROIT", "Frais généraux", 2, 62),
  acct("c622604", "622604000", "↳ HAXE CONSULTING", "Frais généraux", 2, 62),
  acct("c622605", "622605000", "↳ RMS ENERGIES", "Frais généraux", 2, 62),
  acct("c622606", "622606000", "↳ CENTRAL NANTE", "Frais généraux", 2, 62),
  acct("c622607", "622607000", "↳ GREGOIRE CONCHON", "Frais généraux", 2, 62),
  acct("c622608", "622608000", "↳ PROVIDERS GROUPE", "Frais généraux", 2, 62),
  acct("c622609", "622609000", "↳ AUTRE", "Frais généraux", 2, 62),
  acct("c622800", "622800000", "Divers", "Frais généraux", 1, 62, {
    plannedMonthly: [200, 200, 200, 200, 200, 200, 200],
  }),
  acct("c623100", "623100000", "Annonces et insertions", "Frais généraux", 1, 62, {
    sumOf: ["c623110"],
    plannedMonthly: [100, 100, 100, 100, 100, 100, 100],
  }),
  acct("c623110", "623110000", "↳ LINKEDIN", "Frais généraux", 2, 62),
  acct("c623400", "623400000", "Cadeaux à la clientèle", "Frais généraux", 1, 62, {
    plannedMonthly: [6000, 6000, 6000, 6000, 6000, 6000, 6000],
  }),
  acct("c623600", "623600000", "Catalogues et imprimés", "Frais généraux", 1, 62, {
    plannedMonthly: [100, 100, 100, 100, 100, 100, 100],
  }),
  acct("c623800", "623800000", "Divers / pourboires, don courant", "Frais généraux", 1, 62, {
    plannedMonthly: [2000, 2000, 2000, 2000, 2000, 2000, 2000],
  }),
  acct("c625100", "625100000", "Voyages et déplacements", "Frais généraux", 1, 62, {
    plannedMonthly: [1000, 1000, 1000, 1000, 1000, 1000, 1000],
  }),
  acct("c625700", "625700000", "Réceptions", "Frais généraux", 1, 62, {
    plannedMonthly: [1000, 1000, 1000, 1000, 1000, 1000, 1000],
  }),
  acct("c626000", "626000000", "Frais postaux et télécom", "Frais généraux", 1, 62, {
    sumOf: ["c626200", "c626300", "c626400", "c626500", "c626600", "c626100", "c626700"],
    plannedMonthly: [95, 95, 95, 95, 95, 95, 95],
  }),
  acct("c626200", "626200000", "↳ FREE", "Frais généraux", 2, 62),
  acct("c626300", "626300000", "↳ ORANGE", "Frais généraux", 2, 62),
  acct("c626400", "626400000", "↳ IONOS", "Frais généraux", 2, 62),
  acct("c626500", "626500000", "↳ BOUYGUES", "Frais généraux", 2, 62),
  acct("c626600", "626600000", "↳ RINGOVER", "Frais généraux", 2, 62),
  acct("c626100", "626100000", "↳ LA POSTE", "Frais généraux", 2, 62),
  acct("c626700", "626700000", "↳ AUTRE", "Frais généraux", 2, 62),
  acct("c627000", "627000000", "Services bancaires", "Frais généraux", 1, 62, {
    plannedMonthly: [135, 135, 135, 135, 135, 135, 135],
  }),
  acct("c628100", "628100000", "Concours divers / cotisations", "Frais généraux", 1, 62, {
    sumOf: ["c628110"],
    plannedMonthly: [1350, 1350, 1350, 1350, 1350, 1350, 1350],
  }),
  acct("c628110", "628110000", "↳ QUALIFELEC", "Frais généraux", 2, 62),
  acct("c62811", "628110000", "Management fees Holding", "Frais généraux", 1, 62, {
    accountPrefixes: ["62811", "628110"],
    plannedMonthly: [4600, 4600, 4600, 4600, 4600, 4600, 4600],
  }),
  acct("c628400", "628400000", "Frais de recrutement", "Frais généraux", 1, 62, {
    plannedMonthly: [1000, 1000, 1000, 1000, 1000, 1000, 1000],
  }),
];

export const PNL_CLASS_63_LINES: PnLLineDefinition[] = [
  acct("c633300", "633300000", "Formation professionnelle continue", "Frais généraux", 1, 63, {
    plannedMonthly: [135, 135, 135, 135, 135, 135, 135],
  }),
  acct("c635110", "635110000", "Contribution Economique Territoriale", "Frais généraux", 1, 63, {
    plannedMonthly: [50, 50, 50, 50, 50, 50, 50],
  }),
  acct("c635800", "635800000", "Autres droits", "Frais généraux", 1, 63),
];

export const PNL_CLASS_64_LINES: PnLLineDefinition[] = [
  acct("c641100", "641100000", "Salaires, appointements", "Frais généraux", 1, 64, {
    accountPrefixes: ["641"],
    plannedMonthly: [36475, 36475, 18238, 36475, 36475, 36475, 36475],
  }),
  acct("c641400", "641400000", "Indemnités et avantages divers", "Frais généraux", 1, 64),
  acct("c645100", "645100000", "Cotisations à l'Urssaf", "Frais généraux", 1, 64, {
    plannedMonthly: [8050, 8050, 8050, 8050, 8050, 8050, 8050],
  }),
  acct("c645200", "645200000", "Cotisations aux mutuelles", "Frais généraux", 1, 64, {
    plannedMonthly: [1250, 1250, 1250, 1250, 1250, 1250, 1250],
  }),
  acct("c645300", "645300000", "Cotisations aux caisses de retraites", "Frais généraux", 1, 64, {
    plannedMonthly: [600, 600, 600, 600, 600, 600, 600],
  }),
  acct("c647000", "647000000", "Autres charges sociales", "Frais généraux", 1, 64, {
    plannedMonthly: [6955, 6955, 6955, 6955, 6955, 6955, 6955],
  }),
  acct("c647500", "647500000", "Médecine du travail, pharmacie", "Frais généraux", 1, 64, {
    plannedMonthly: [100, 100, 100, 100, 100, 100, 100],
  }),
];

export const PNL_CLASS_65_LINES: PnLLineDefinition[] = [
  acct("c651100", "651100000", "Redevances, licences", "Frais généraux", 1, 65, {
    sumOf: ["c651101", "c651102", "c651103", "c651104", "c651105", "c651106"],
    plannedMonthly: [1560, 1560, 1560, 1560, 1560, 1560, 1560],
  }),
  acct("c651101", "651101000", "↳ MICROSOFT", "Frais généraux", 2, 65),
  acct("c651102", "651102000", "↳ OCTOPUSMIND", "Frais généraux", 2, 65),
  acct("c651103", "651103000", "↳ ADOBE", "Frais généraux", 2, 65),
  acct("c651104", "651104000", "↳ PENNYLANE", "Frais généraux", 2, 65),
  acct("c651105", "651105000", "↳ SAGE", "Frais généraux", 2, 65),
  acct("c651106", "651106000", "↳ Autre / non catégorisé", "Frais généraux", 2, 65),
  acct("c658200", "658200000", "Pénalités, amendes fiscales", "Frais généraux", 1, 65),
  acct("c656000", "656000000", "Pertes de change", "Frais généraux", 1, 65),
  acct("c658000", "658000000", "Charges diverses de gestion", "Frais généraux", 1, 65),
];

const CLASS_60_TOP_IDS = PNL_CLASS_60_LINES.filter((l) => l.level === 1).map((l) => l.id);
const CLASS_61_TOP_IDS = PNL_CLASS_61_LINES.filter((l) => l.level === 1).map((l) => l.id);
const CLASS_62_TOP_IDS = PNL_CLASS_62_LINES.filter((l) => l.level === 1).map((l) => l.id);
const CLASS_63_TOP_IDS = PNL_CLASS_63_LINES.map((l) => l.id);
const CLASS_64_TOP_IDS = PNL_CLASS_64_LINES.map((l) => l.id);
const CLASS_65_TOP_IDS = PNL_CLASS_65_LINES.filter((l) => l.level === 1).map((l) => l.id);

/** Détail charges par classe comptable (60 → 65) avec sous-totaux. */
export const PNL_DETAILED_CHARGE_LINES: PnLLineDefinition[] = [
  { id: "grp_class_60", label: "Classe 60 - Achats", kind: "section", section: "detail", level: 0 },
  ...PNL_CLASS_60_LINES,
  classSubtotal(60, CLASS_60_TOP_IDS),

  {
    id: "grp_class_61",
    label: "Classe 61 - Services extérieurs A",
    kind: "section",
    section: "detail",
    level: 0,
  },
  ...PNL_CLASS_61_LINES,
  classSubtotal(61, CLASS_61_TOP_IDS),

  {
    id: "grp_class_62",
    label: "Classe 62 - Services extérieurs B",
    kind: "section",
    section: "detail",
    level: 0,
  },
  ...PNL_CLASS_62_LINES,
  classSubtotal(62, CLASS_62_TOP_IDS),

  {
    id: "grp_class_63",
    label: "Classe 63 - Impôts, taxes et versements assimilés",
    kind: "section",
    section: "detail",
    level: 0,
  },
  ...PNL_CLASS_63_LINES,
  classSubtotal(63, CLASS_63_TOP_IDS),

  {
    id: "grp_class_64",
    label: "Classe 64 - Charges de personnel",
    kind: "section",
    section: "detail",
    level: 0,
  },
  ...PNL_CLASS_64_LINES,
  classSubtotal(64, CLASS_64_TOP_IDS),

  {
    id: "grp_class_65",
    label: "Classe 65 - Autres charges de gestion courante",
    kind: "section",
    section: "detail",
    level: 0,
  },
  ...PNL_CLASS_65_LINES,
  classSubtotal(65, CLASS_65_TOP_IDS),
];

/** Tous les comptes feuilles (pour mapping trial balance). */
export const PNL_ALL_ACCOUNT_LINES: PnLLineDefinition[] = [
  ...PNL_CLASS_60_LINES,
  ...PNL_CLASS_61_LINES,
  ...PNL_CLASS_62_LINES,
  ...PNL_CLASS_63_LINES,
  ...PNL_CLASS_64_LINES,
  ...PNL_CLASS_65_LINES,
];
