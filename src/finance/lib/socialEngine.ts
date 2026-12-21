import type { DafStore, PayrollLine, SocialDisbursementLine } from "@/finance/lib/dafTypes";
import type { PnlForecastOverrides } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { trialBalanceMovement, type TrialBalanceRow } from "@/finance/lib/pnlEngine";

/** Colonnes forecast de l'onglet SOCIAL Excel (Juin F … Déc F). */
export const SOCIAL_FORECAST_COL_BY_MONTH: Record<string, string> = {
  "2026-06": "Juin F",
  "2026-07": "Juil F",
  "2026-08": "Août F",
  "2026-09": "Sep F",
  "2026-10": "Oct F",
  "2026-11": "Nov F",
  "2026-12": "Déc F",
};

export type SocialMonthBreakdown = {
  monthKey: string;
  netTotal: number;
  urssaf: number;
  mutuelle: number;
  retraite: number;
  cibtp: number;
  totalDisbursements: number;
};

export type SocialEngineResult = {
  months: SocialMonthBreakdown[];
  disbursementRows: SocialDisbursementLine[];
  byMonth: Record<string, SocialMonthBreakdown>;
  /** true si les montants viennent de l'import Excel (échéancier trimestriel). */
  fromImport: boolean;
  /** Source effective du moteur. */
  source: "excel" | "rates" | "erp";
  /** Par mois : ERP (réel), projection (moyenne), excel ou rates. */
  monthSources: Record<string, "erp" | "projection" | "excel" | "rates">;
};

function isPayrollActiveInMonth(line: PayrollLine, monthKey: string): boolean {
  if (line.exitDate) {
    const exitMonth = line.exitDate.slice(0, 7);
    if (exitMonth < monthKey) return false;
  }
  const status = line.status.toLowerCase();
  if (status === "sorti" || status.includes("sorti")) {
    if (!line.exitDate) return false;
    const exitMonth = line.exitDate.slice(0, 7);
    if (exitMonth < monthKey) return false;
  }
  return line.active || status === "actif";
}

/** Ancien « Ajouter » remplissait chaque YYYY-MM à 0 — à ignorer (repli sur netMonthly). */
export function isLegacyZeroMonthlySeed(monthly: Record<string, number>): boolean {
  const yyyyMm = Object.entries(monthly).filter(([k]) => /^\d{4}-\d{2}$/.test(k));
  return yyyyMm.length > 0 && yyyyMm.every(([, v]) => v === 0);
}

/** Net mensuel forecast d'un salarié (mois Suivi, colonne F Excel ou netMonthly). */
export function forecastNetForMonth(line: PayrollLine, monthKey: string): number {
  if (!isPayrollActiveInMonth(line, monthKey)) return 0;
  if (line.source === "suivi") return line.monthly?.[monthKey] ?? line.netMonthly;
  const monthly = line.monthly;
  // Saisie manuelle : override YYYY-MM (mêmes clés que les colonnes Suivi).
  if (monthly && !isLegacyZeroMonthlySeed(monthly) && monthKey in monthly) {
    return monthly[monthKey]!;
  }
  const col = SOCIAL_FORECAST_COL_BY_MONTH[monthKey];
  if (col && monthly?.[col] != null) return monthly[col]!;
  return line.netMonthly;
}

/**
 * Charges hors net d'un salarié issues de Suivi (chargé − net) ; null si le mois n'est pas
 * couvert (ligne Excel / saisie, ou au-delà de la fenêtre Suivi) → taux ou prorata.
 */
export function forecastChargesForMonth(line: PayrollLine, monthKey: string): number | null {
  if (!isPayrollActiveInMonth(line, monthKey)) return 0;
  return line.chargesMonthly?.[monthKey] ?? null;
}

function findDisbursementRow(
  rows: SocialDisbursementLine[],
  match: (label: string) => boolean,
): SocialDisbursementLine | undefined {
  return rows.find((r) => match(r.label));
}

function amountForExcelCol(row: SocialDisbursementLine | undefined, col: string): number {
  return row?.monthly[col] ?? 0;
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function accountDigits(row: TrialBalanceRow): string {
  return String(row.number ?? row.formatted_number ?? "").replace(/\D/g, "");
}

function sum64FromTb(
  rows: TrialBalanceRow[] | undefined,
): Omit<SocialMonthBreakdown, "monthKey"> | null {
  if (!rows?.length) return null;
  let netTotal = 0;
  let urssaf = 0;
  let mutuelle = 0;
  let retraite = 0;
  let cibtp = 0;
  let other = 0;
  for (const row of rows) {
    const digits = accountDigits(row);
    if (!digits.startsWith("64")) continue;
    const amt = Math.abs(trialBalanceMovement(row));
    if (amt === 0) continue;
    if (digits.startsWith("641")) netTotal += amt;
    else if (digits.startsWith("6451")) urssaf += amt;
    else if (digits.startsWith("6452")) mutuelle += amt;
    else if (digits.startsWith("6453")) retraite += amt;
    else if (digits.startsWith("647")) cibtp += amt;
    else if (digits.startsWith("645")) urssaf += amt;
    else other += amt;
  }
  netTotal += other;
  const totalDisbursements = netTotal + urssaf + mutuelle + retraite + cibtp;
  if (totalDisbursements <= 0) return null;
  return { netTotal, urssaf, mutuelle, retraite, cibtp, totalDisbursements };
}

function averageBreakdown(rows: SocialMonthBreakdown[]): Omit<SocialMonthBreakdown, "monthKey"> {
  const n = Math.max(1, rows.length);
  return {
    netTotal: rows.reduce((s, r) => s + r.netTotal, 0) / n,
    urssaf: rows.reduce((s, r) => s + r.urssaf, 0) / n,
    mutuelle: rows.reduce((s, r) => s + r.mutuelle, 0) / n,
    retraite: rows.reduce((s, r) => s + r.retraite, 0) / n,
    cibtp: rows.reduce((s, r) => s + r.cibtp, 0) / n,
    totalDisbursements: rows.reduce((s, r) => s + r.totalDisbursements, 0) / n,
  };
}

function buildSocialMonthFromRates(store: DafStore, monthKey: string): SocialMonthBreakdown {
  const a = store.payrollAssumptions;
  const netTotal = store.payrollLines.reduce(
    (sum, line) => sum + forecastNetForMonth(line, monthKey),
    0,
  );
  let urssaf = netTotal * a.urssafRate;
  let mutuelle = netTotal * a.mutuelleRate;
  let retraite = netTotal * a.retraiteRate;
  let cibtp = netTotal * (a.cibtpRate ?? 0);
  // Charges Suivi connues par salarié : total réel, ventilé selon les taux.
  const detailed = store.payrollLines.filter((line) => line.chargesMonthly);
  if (detailed.length) {
    const ratesCharges = urssaf + mutuelle + retraite + cibtp;
    const suiviCharges = store.payrollLines.reduce((sum, line) => {
      const known = forecastChargesForMonth(line, monthKey);
      if (known != null) return sum + known;
      const rate = a.urssafRate + a.mutuelleRate + a.retraiteRate + (a.cibtpRate ?? 0);
      return sum + forecastNetForMonth(line, monthKey) * rate;
    }, 0);
    if (ratesCharges > 0) {
      const k = suiviCharges / ratesCharges;
      urssaf *= k;
      mutuelle *= k;
      retraite *= k;
      cibtp *= k;
    } else {
      urssaf = suiviCharges;
    }
  }
  const totalDisbursements = netTotal + urssaf + mutuelle + retraite + cibtp;
  return { monthKey, netTotal, urssaf, mutuelle, retraite, cibtp, totalDisbursements };
}

/** Lit les décaissements importés Excel (échéancier réel : trimestriel, etc.). */
function buildSocialEngineFromImport(
  store: DafStore,
  monthKeys: string[],
): SocialEngineResult | null {
  const imported = store.socialDisbursements ?? [];
  if (imported.length === 0) return null;

  const netRow = findDisbursementRow(imported, (l) => l.includes("Salaire NET"));
  const urssafRow = findDisbursementRow(imported, (l) => l.includes("URSSAF"));
  const mutuelleRow = findDisbursementRow(imported, (l) => l.includes("Mutuelle"));
  const retraiteRow = findDisbursementRow(imported, (l) => l.includes("Retraite"));
  const cibtpRow = findDisbursementRow(imported, (l) => l.includes("CIBTP"));
  const totalRow = findDisbursementRow(imported, (l) => l.includes("TOTAL DÉCAISSEMENTS"));

  const months: SocialMonthBreakdown[] = monthKeys.map((monthKey) => {
    const col = SOCIAL_FORECAST_COL_BY_MONTH[monthKey];
    if (!col) {
      return buildSocialMonthFromRates(store, monthKey);
    }
    const netTotal = amountForExcelCol(netRow, col);
    const urssaf = amountForExcelCol(urssafRow, col);
    const mutuelle = amountForExcelCol(mutuelleRow, col);
    const retraite = amountForExcelCol(retraiteRow, col);
    const cibtp = amountForExcelCol(cibtpRow, col);
    const totalDisbursements =
      amountForExcelCol(totalRow, col) || netTotal + urssaf + mutuelle + retraite + cibtp;
    return { monthKey, netTotal, urssaf, mutuelle, retraite, cibtp, totalDisbursements };
  });

  const disbursementRows: SocialDisbursementLine[] = imported.map((row) => ({
    label: row.label,
    monthly: Object.fromEntries(
      monthKeys.map((mk) => {
        const col = SOCIAL_FORECAST_COL_BY_MONTH[mk];
        return [mk, col ? (row.monthly[col] ?? 0) : 0];
      }),
    ),
  }));

  return {
    months,
    disbursementRows,
    byMonth: Object.fromEntries(months.map((m) => [m.monthKey, m])),
    fromImport: true,
    source: "excel",
    monthSources: Object.fromEntries(months.map((m) => [m.monthKey, "excel" as const])),
  };
}

/** Réel ERP 64x (mois passés) + moyenne 3 mois (futurs). */
function buildSocialEngineFromErp(store: DafStore, monthKeys: string[]): SocialEngineResult | null {
  const tb = store.trialBalanceRowsByMonth ?? {};
  const current = currentMonthKey();
  const erpByMonth: SocialMonthBreakdown[] = [];
  const monthSources: Record<string, "erp" | "projection" | "excel" | "rates"> = {};

  for (const mk of monthKeys) {
    const parsed = sum64FromTb(tb[mk] as TrialBalanceRow[] | undefined);
    if (parsed && mk <= current) {
      erpByMonth.push({ ...parsed, monthKey: mk });
      monthSources[mk] = "erp";
    }
  }
  if (erpByMonth.length === 0) return null;

  const months: SocialMonthBreakdown[] = monthKeys.map((monthKey) => {
    const existing = erpByMonth.find((m) => m.monthKey === monthKey);
    if (existing) return existing;
    const history = erpByMonth.filter((m) => m.monthKey < monthKey).slice(-3);
    const base = history.length
      ? averageBreakdown(history)
      : averageBreakdown(erpByMonth.slice(-3));
    monthSources[monthKey] = "projection";
    return { ...base, monthKey };
  });

  const disbursementRows: SocialDisbursementLine[] = [
    {
      label: "Salaire / 641 (ERP)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.netTotal])),
    },
    {
      label: "URSSAF / 645 (ERP)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.urssaf])),
    },
    {
      label: "Mutuelle (ERP)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.mutuelle])),
    },
    {
      label: "Retraite (ERP)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.retraite])),
    },
    {
      label: "CIBTP / 647 (ERP)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.cibtp])),
    },
    {
      label: "TOTAL DÉCAISSEMENTS",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.totalDisbursements])),
    },
  ];

  return {
    months,
    disbursementRows,
    byMonth: Object.fromEntries(months.map((m) => [m.monthKey, m])),
    fromImport: false,
    source: "erp",
    monthSources,
  };
}

/** Calcule la masse salariale (taux mensuels — sociétés sans import Excel). */
function buildSocialEngineFromRates(store: DafStore, monthKeys: string[]): SocialEngineResult {
  const a = store.payrollAssumptions;
  const months = monthKeys.map((monthKey) => buildSocialMonthFromRates(store, monthKey));

  const disbursementRows: SocialDisbursementLine[] = [
    {
      label: "Salaire NET (mensuel)",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.netTotal])),
    },
    {
      label: `URSSAF (${(a.urssafRate * 100).toFixed(1)} %)`,
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.urssaf])),
    },
    {
      label: `Mutuelle (${(a.mutuelleRate * 100).toFixed(1)} %)`,
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.mutuelle])),
    },
    {
      label: `Retraite PRO BTP (${(a.retraiteRate * 100).toFixed(1)} %)`,
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.retraite])),
    },
    {
      label: `CIBTP (${((a.cibtpRate ?? 0) * 100).toFixed(1)} %)`,
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.cibtp])),
    },
    {
      label: "TOTAL DÉCAISSEMENTS",
      monthly: Object.fromEntries(months.map((m) => [m.monthKey, m.totalDisbursements])),
    },
  ];

  return {
    months,
    disbursementRows,
    byMonth: Object.fromEntries(months.map((m) => [m.monthKey, m])),
    fromImport: false,
    source: "rates",
    monthSources: Object.fromEntries(months.map((m) => [m.monthKey, "rates" as const])),
  };
}

/** Masse salariale et décaissements sociaux — ERP, Excel ou taux. */
export function buildSocialEngine(
  store: DafStore,
  monthKeys: string[] = getPnlBudgetMonths(store.settings),
): SocialEngineResult {
  const mode = store.socialEngineMode ?? "auto";
  if (mode === "erp") {
    return (
      buildSocialEngineFromErp(store, monthKeys) ??
      buildSocialEngineFromImport(store, monthKeys) ??
      buildSocialEngineFromRates(store, monthKeys)
    );
  }
  if (mode === "rates") return buildSocialEngineFromRates(store, monthKeys);
  return (
    buildSocialEngineFromImport(store, monthKeys) ?? buildSocialEngineFromRates(store, monthKeys)
  );
}

/** Décaissements sociaux d'un mois (entrée Tréso Forecast). */
export function socialDisbursementsForMonth(store: DafStore, monthKey: string): number {
  const row = buildSocialEngine(store, [monthKey]).byMonth[monthKey];
  return row?.totalDisbursements ?? 0;
}

/** Overrides P&L forecast — classe 64 alimentée par le moteur social. */
export function socialPnlOverrides(
  social: SocialEngineResult,
  existing: PnlForecastOverrides = {},
): PnlForecastOverrides {
  const out: PnlForecastOverrides = { ...existing };

  const setLine = (lineId: string, pick: (m: SocialMonthBreakdown) => number) => {
    const bucket = { ...(out[lineId] ?? {}) };
    for (const m of social.months) {
      bucket[m.monthKey] = pick(m);
    }
    out[lineId] = bucket;
  };

  setLine("c641100", (m) => m.netTotal);
  setLine("c645100", (m) => m.urssaf);
  setLine("c645200", (m) => m.mutuelle);
  setLine("c645300", (m) => m.retraite);
  setLine("c647500", (m) => m.cibtp);

  return out;
}

export function mergeSocialIntoStoreOverrides(
  store: DafStore,
  monthKeys?: string[],
): PnlForecastOverrides {
  const social = buildSocialEngine(store, monthKeys);
  return socialPnlOverrides(social, store.pnlForecastOverrides);
}
