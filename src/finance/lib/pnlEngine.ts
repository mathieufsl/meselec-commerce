import {
  getPnlBudgetMonths,
  PNL_LINE_DEFINITIONS,
  PNL_PLANNED_BUDGET_MONTHS,
  type PnLLineDefinition,
} from "@/finance/data/pnlTemplate";

export type TrialBalanceRow = {
  number: string;
  formatted_number?: string;
  label: string;
  debits: string;
  credits: string;
  balance?: string;
};

export type PnLMonthlyValues = Record<string, number> & { total: number };

export type PnLComputedLine = PnLLineDefinition & {
  planned: PnLMonthlyValues;
  realised: PnLMonthlyValues;
  plannedYtd: number;
  realisedYtd: number;
};

export type PnLKpis = {
  produitsPlanned: number;
  produitsRealised: number;
  chargesPlanned: number;
  chargesRealised: number;
  resultatPlanned: number;
  resultatRealised: number;
};

export type PnLForecastOverrides = Record<string, Partial<Record<string, number>>>;

export type PnLCustomLineInput = {
  id: string;
  label: string;
  section: "produits" | "charges";
  accountNumber?: string;
  category?: string;
};

const CUSTOM_ID_PREFIX = "custom:";

export function isPnlCustomLineId(id: string): boolean {
  return id.startsWith(CUSTOM_ID_PREFIX);
}

/** Transforme une saisie UI en définition P&L éditable. */
export function customLineToDefinition(line: PnLCustomLineInput): PnLLineDefinition {
  const accountNumber = line.accountNumber?.replace(/\D/g, "") || undefined;
  return {
    id: line.id,
    label: line.label.trim() || "Ligne hors mapping",
    kind: "detail",
    section: line.section,
    level: 1,
    category: line.category?.trim() || "Hors mapping",
    ...(accountNumber ? { accountNumber, accountPrefixes: [accountNumber] } : {}),
    // Marqueur pour canEditForecast (détail avec plannedMonthly).
    plannedMonthly: [0, 0, 0, 0, 0, 0, 0],
  };
}

function mergeDefinitionsWithCustoms(customLines: PnLCustomLineInput[] = []): {
  defs: PnLLineDefinition[];
  customIds: Set<string>;
} {
  const customDefs = customLines
    .filter((l) => l.id && (l.section === "produits" || l.section === "charges"))
    .map(customLineToDefinition);
  const customIds = new Set(customDefs.map((d) => d.id));
  if (!customDefs.length) return { defs: PNL_LINE_DEFINITIONS, customIds };

  const bySection = {
    produits: customDefs.filter((d) => d.section === "produits"),
    charges: customDefs.filter((d) => d.section === "charges"),
  };

  const defs: PnLLineDefinition[] = PNL_LINE_DEFINITIONS.map((def) => {
    if (def.id === "total_produits" && bySection.produits.length) {
      return {
        ...def,
        sumOf: [...(def.sumOf ?? []), ...bySection.produits.map((d) => d.id)],
      };
    }
    if (def.id === "total_charges_exploitation" && bySection.charges.length) {
      return {
        ...def,
        sumOf: [...(def.sumOf ?? []), ...bySection.charges.map((d) => d.id)],
      };
    }
    return def;
  });

  const insertBefore = (anchorId: string, extras: PnLLineDefinition[]) => {
    if (!extras.length) return;
    const idx = defs.findIndex((d) => d.id === anchorId);
    if (idx < 0) defs.push(...extras);
    else defs.splice(idx, 0, ...extras);
  };
  insertBefore("total_produits", bySection.produits);
  insertBefore("total_charges_exploitation", bySection.charges);

  return { defs, customIds };
}

function parseAmount(value: string | number | null | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return 0;
  const n = Number.parseFloat(value.trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function normalizeAccountNumber(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function accountNumberForMapping(row: TrialBalanceRow): string {
  const short = normalizeAccountNumber(row.number);
  const full = row.formatted_number ? normalizeAccountNumber(row.formatted_number) : "";
  return full.length > short.length ? full : short;
}

function accountClass(number: string): "charge" | "revenue" | "other" {
  const n = normalizeAccountNumber(number);
  if (n.startsWith("6")) return "charge";
  if (n.startsWith("7")) return "revenue";
  return "other";
}

export function trialBalanceMovement(row: TrialBalanceRow): number {
  const account = accountNumberForMapping(row);
  const debits = parseAmount(row.debits);
  const credits = parseAmount(row.credits);
  const cls = accountClass(account);
  let movement = debits - credits;
  if (cls === "revenue") movement = credits - debits;
  if (movement !== 0 || row.balance == null) return movement;
  return parseAmount(row.balance);
}

function emptyMonthly(displayMonths: string[]): PnLMonthlyValues {
  return { ...Object.fromEntries(displayMonths.map((m) => [m, 0])), total: 0 };
}

function sumMonthly(
  a: PnLMonthlyValues,
  b: PnLMonthlyValues,
  displayMonths: string[],
): PnLMonthlyValues {
  const out = emptyMonthly(displayMonths);
  for (const m of displayMonths) out[m] = (a[m] ?? 0) + (b[m] ?? 0);
  out.total = displayMonths.reduce((s, m) => s + (out[m] ?? 0), 0);
  return out;
}

function scaleMonthly(
  values: PnLMonthlyValues,
  factor: number,
  displayMonths: string[],
): PnLMonthlyValues {
  const out = emptyMonthly(displayMonths);
  for (const m of displayMonths) out[m] = (values[m] ?? 0) * factor;
  out.total = displayMonths.reduce((s, m) => s + (out[m] ?? 0), 0);
  return out;
}

function fromPlannedArray(
  monthly: number[] | undefined,
  displayMonths: string[],
): PnLMonthlyValues {
  const out = emptyMonthly(displayMonths);
  if (!monthly?.length) return out;
  for (const m of displayMonths) {
    const idx = (PNL_PLANNED_BUDGET_MONTHS as readonly string[]).indexOf(m);
    out[m] = idx >= 0 ? (monthly[idx] ?? 0) : 0;
  }
  out.total = displayMonths.reduce((s, m) => s + (out[m] ?? 0), 0);
  return out;
}

export function matchAccountToLineId(
  accountNumber: string,
  definitions: PnLLineDefinition[] = PNL_LINE_DEFINITIONS,
): string | null {
  const normalized = normalizeAccountNumber(accountNumber);
  if (!normalized) return null;
  let best: { lineId: string; len: number } | null = null;
  for (const def of definitions) {
    if (!def.accountPrefixes?.length) continue;
    for (const prefix of def.accountPrefixes) {
      const p = normalizeAccountNumber(prefix);
      if (!p) continue;
      if (normalized === p || normalized.startsWith(p)) {
        if (!best || p.length > best.len) best = { lineId: def.id, len: p.length };
      }
    }
  }
  return best?.lineId ?? null;
}

export function aggregateTrialBalanceByLine(
  rowsByMonth: Partial<Record<string, TrialBalanceRow[]>>,
  displayMonths: string[],
  definitions: PnLLineDefinition[] = PNL_LINE_DEFINITIONS,
): Map<string, PnLMonthlyValues> {
  const map = new Map<string, PnLMonthlyValues>();
  const add = (lineId: string, month: string, amount: number) => {
    if (!map.has(lineId)) map.set(lineId, emptyMonthly(displayMonths));
    const bucket = map.get(lineId)!;
    bucket[month] = (bucket[month] ?? 0) + amount;
    bucket.total = displayMonths.reduce((s, m) => s + (bucket[m] ?? 0), 0);
  };
  for (const month of displayMonths) {
    for (const row of rowsByMonth[month] ?? []) {
      const account = accountNumberForMapping(row);
      const amount = trialBalanceMovement(row);
      if (!amount) continue;
      const lineId = matchAccountToLineId(account, definitions);
      if (lineId) {
        add(lineId, month, amount);
        continue;
      }
      // Comptes Pennylane non mappés dans le template → lignes fourre-tout.
      if (account.startsWith("7")) add("autres_produits_non_mappes", month, amount);
      else if (account.startsWith("6")) add("autres_charges_non_mappees", month, amount);
    }
  }
  return map;
}

function resolveLineValues(
  lineId: string,
  plannedMap: Map<string, PnLMonthlyValues>,
  realisedMap: Map<string, PnLMonthlyValues>,
  cache: Map<string, { planned: PnLMonthlyValues; realised: PnLMonthlyValues }>,
  displayMonths: string[],
  defById: Map<string, PnLLineDefinition>,
  customIds: Set<string>,
): { planned: PnLMonthlyValues; realised: PnLMonthlyValues } {
  const cached = cache.get(lineId);
  if (cached) return cached;

  const def = defById.get(lineId);
  if (!def) {
    const empty = { planned: emptyMonthly(displayMonths), realised: emptyMonthly(displayMonths) };
    cache.set(lineId, empty);
    return empty;
  }

  let planned = plannedMap.get(lineId) ?? fromPlannedArray(def.plannedMonthly, displayMonths);
  let realised = realisedMap.get(lineId) ?? emptyMonthly(displayMonths);

  if (def.sumOf?.length) {
    let childrenPlanned = emptyMonthly(displayMonths);
    let childrenRealised = emptyMonthly(displayMonths);
    let customPlanned = emptyMonthly(displayMonths);
    for (const childId of def.sumOf) {
      const child = resolveLineValues(
        childId,
        plannedMap,
        realisedMap,
        cache,
        displayMonths,
        defById,
        customIds,
      );
      childrenPlanned = sumMonthly(childrenPlanned, child.planned, displayMonths);
      childrenRealised = sumMonthly(childrenRealised, child.realised, displayMonths);
      if (customIds.has(childId)) {
        customPlanned = sumMonthly(customPlanned, child.planned, displayMonths);
      }
    }
    const directRealised = realisedMap.get(lineId) ?? emptyMonthly(displayMonths);
    realised = sumMonthly(childrenRealised, directRealised, displayMonths);
    if (!def.plannedMonthly && !plannedMap.has(lineId)) {
      planned = childrenPlanned;
    } else if (
      customPlanned.total > 0.005 ||
      [...customIds].some((id) => def.sumOf?.includes(id))
    ) {
      // Totaux template figés : on y ajoute seulement les lignes hors mapping.
      planned = sumMonthly(planned, customPlanned, displayMonths);
    }
  }

  if (lineId === "charges_neg") {
    planned = scaleMonthly(planned, -1, displayMonths);
    realised = scaleMonthly(realised, -1, displayMonths);
  }

  if (lineId === "resultat_avant_is") {
    const produit = resolveLineValues(
      "total_produits",
      plannedMap,
      realisedMap,
      cache,
      displayMonths,
      defById,
      customIds,
    );
    const charges = resolveLineValues(
      "total_charges_exploitation",
      plannedMap,
      realisedMap,
      cache,
      displayMonths,
      defById,
      customIds,
    );
    planned = sumMonthly(
      produit.planned,
      scaleMonthly(charges.planned, -1, displayMonths),
      displayMonths,
    );
    realised = sumMonthly(
      produit.realised,
      scaleMonthly(charges.realised, -1, displayMonths),
      displayMonths,
    );
  }

  const result = { planned, realised };
  cache.set(lineId, result);
  return result;
}

export function ytdThroughMonth(displayMonths: string[], throughMonth: string): string[] {
  const idx = displayMonths.indexOf(throughMonth);
  if (idx < 0) return displayMonths.filter((m) => m <= throughMonth);
  return displayMonths.slice(0, idx + 1);
}

export function monthTotalThrough(values: PnLMonthlyValues, months: string[]): number {
  return months.reduce((s, m) => s + (values[m] ?? 0), 0);
}

export function buildPnLReport(
  realisedByMonth: Partial<Record<string, TrialBalanceRow[]>>,
  displayMonths: string[] = getPnlBudgetMonths(),
  overrides: PnLForecastOverrides = {},
  customLines: PnLCustomLineInput[] = [],
): { lines: PnLComputedLine[]; kpis: PnLKpis } {
  const { defs, customIds } = mergeDefinitionsWithCustoms(customLines);
  const defById = new Map(defs.map((d) => [d.id, d]));

  const plannedMap = new Map<string, PnLMonthlyValues>();
  for (const def of defs) {
    const planned = fromPlannedArray(def.plannedMonthly, displayMonths);
    const lineOverrides = overrides[def.id];
    if (lineOverrides) {
      for (const m of displayMonths) {
        if (lineOverrides[m] != null) planned[m] = lineOverrides[m]!;
      }
      planned.total = displayMonths.reduce((s, m) => s + (planned[m] ?? 0), 0);
    }
    if (def.plannedMonthly || lineOverrides) plannedMap.set(def.id, planned);
  }

  const realisedMap = aggregateTrialBalanceByLine(realisedByMonth, displayMonths, defs);
  const cache = new Map<string, { planned: PnLMonthlyValues; realised: PnLMonthlyValues }>();
  const visibleLines = defs.filter((d) => d.id !== "charges_neg");

  const lines: PnLComputedLine[] = visibleLines.map((def) => {
    const { planned, realised } = resolveLineValues(
      def.id,
      plannedMap,
      realisedMap,
      cache,
      displayMonths,
      defById,
      customIds,
    );
    return {
      ...def,
      planned,
      realised,
      plannedYtd: planned.total,
      realisedYtd: realised.total,
    };
  });

  const produits = resolveLineValues(
    "total_produits",
    plannedMap,
    realisedMap,
    cache,
    displayMonths,
    defById,
    customIds,
  );
  const charges = resolveLineValues(
    "total_charges_exploitation",
    plannedMap,
    realisedMap,
    cache,
    displayMonths,
    defById,
    customIds,
  );
  const resultat = resolveLineValues(
    "resultat_avant_is",
    plannedMap,
    realisedMap,
    cache,
    displayMonths,
    defById,
    customIds,
  );

  return {
    lines,
    kpis: {
      produitsPlanned: produits.planned.total,
      produitsRealised: produits.realised.total,
      chargesPlanned: charges.planned.total,
      chargesRealised: charges.realised.total,
      resultatPlanned: resultat.planned.total,
      resultatRealised: resultat.realised.total,
    },
  };
}

function hash01(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Réalisé démo : feuilles du template, mois déjà écoulés, variance autour du budget. */
export function seedTrialBalanceRowsByMonth(
  reference = new Date(),
): Record<string, TrialBalanceRow[]> {
  const current = `${reference.getFullYear()}-${String(reference.getMonth() + 1).padStart(2, "0")}`;
  const out: Record<string, TrialBalanceRow[]> = {};
  for (const month of PNL_PLANNED_BUDGET_MONTHS) {
    if (month > current) {
      out[month] = [];
      continue;
    }
    const rows: TrialBalanceRow[] = [];
    for (const def of PNL_LINE_DEFINITIONS) {
      if (!def.accountNumber || def.sumOf?.length) continue;
      const idx = PNL_PLANNED_BUDGET_MONTHS.indexOf(month);
      const planned = def.plannedMonthly?.[idx] ?? 0;
      if (planned === 0 && def.level >= 2) continue;
      const factor = 0.86 + hash01(`${def.id}:${month}`) * 0.28;
      const amount = Math.round(planned * factor);
      if (amount === 0) continue;
      const n = normalizeAccountNumber(def.accountNumber);
      const isRevenue = n.startsWith("7");
      rows.push({
        number: def.accountNumber,
        formatted_number: def.accountNumber,
        label: def.label.replace(/^\s*↳\s*/, ""),
        debits: isRevenue ? "0" : String(amount),
        credits: isRevenue ? String(amount) : "0",
      });
    }
    out[month] = rows;
  }
  return out;
}

export function aggregateTbTotals(
  rowsByMonth: Record<string, TrialBalanceRow[]>,
): Record<string, { produits: number; charges: number }> {
  const out: Record<string, { produits: number; charges: number }> = {};
  for (const [month, rows] of Object.entries(rowsByMonth)) {
    let produits = 0;
    let charges = 0;
    for (const row of rows) {
      const n = accountNumberForMapping(row);
      const mv = trialBalanceMovement(row);
      if (n.startsWith("7")) produits += mv;
      else if (n.startsWith("6")) charges += mv;
    }
    if (produits || charges) out[month] = { produits, charges };
  }
  return out;
}

export const PNL_CLASS_LABELS: Record<string, string> = {
  produits: "Produits d'exploitation",
  60: "Cl.60 Achats",
  61: "Cl.61 Services extérieurs A",
  62: "Cl.62 Services extérieurs B",
  63: "Cl.63 Impôts et taxes",
  64: "Cl.64 Personnel",
  65: "Cl.65 Autres charges",
};

export type PnLCategoryRow = {
  id: string;
  label: string;
  plannedYtd: number;
  realisedYtd: number;
  plannedMonth: number;
  realisedMonth: number;
};

export function categorySituation(
  lines: PnLComputedLine[],
  ytdMonths: string[],
  focusMonth: string,
): PnLCategoryRow[] {
  const line = (id: string) => lines.find((l) => l.id === id);
  const pick = (id: string, label: string): PnLCategoryRow | null => {
    const l = line(id);
    if (!l) return null;
    return {
      id,
      label,
      plannedYtd: monthTotalThrough(l.planned, ytdMonths),
      realisedYtd: monthTotalThrough(l.realised, ytdMonths),
      plannedMonth: l.planned[focusMonth] ?? 0,
      realisedMonth: l.realised[focusMonth] ?? 0,
    };
  };
  return [
    pick("total_produits", PNL_CLASS_LABELS["produits"] ?? "Produits"),
    pick("st_class_60", PNL_CLASS_LABELS["60"] ?? "Cl.60"),
    pick("st_class_61", PNL_CLASS_LABELS["61"] ?? "Cl.61"),
    pick("st_class_62", PNL_CLASS_LABELS["62"] ?? "Cl.62"),
    pick("st_class_63", PNL_CLASS_LABELS["63"] ?? "Cl.63"),
    pick("st_class_64", PNL_CLASS_LABELS["64"] ?? "Cl.64"),
    pick("st_class_65", PNL_CLASS_LABELS["65"] ?? "Cl.65"),
    pick("total_charges_exploitation", "Total charges d'exploitation"),
    pick("resultat_avant_is", "Résultat avant IS"),
  ].filter((r): r is PnLCategoryRow => r != null);
}
