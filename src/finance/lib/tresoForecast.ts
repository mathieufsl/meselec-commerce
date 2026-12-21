import { addDays, format as formatDate } from "date-fns";
import type { ClientInvoice, DafStore } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { addMonthsKey, currentMonthKey, monthKeysFrom } from "@/finance/lib/format";
import { buildPnLReport, monthTotalThrough, ytdThroughMonth } from "@/finance/lib/pnlEngine";
import {
  mergeSocialIntoStoreOverrides,
  socialDisbursementsForMonth,
} from "@/finance/lib/socialEngine";
import { buildSupplierSchedule } from "@/finance/lib/supplierSchedule";

export type TresoMonthRow = {
  monthKey: string;
  opening: number;
  encaissements: number;
  opex: number;
  prelevements: number;
  social: number;
  ccaNet: number;
  tva: number;
  closing: number;
  afterCostKilling: number;
};

export type TresoScenarioCode = "base" | "prudent" | "stress";

export type TresoScenario = {
  code: TresoScenarioCode;
  label: string;
  collectionRate: number;
  collectionDelayMonths: number;
  expenseMultiplier: number;
};

export const TRESO_SCENARIOS: TresoScenario[] = [
  {
    code: "base",
    label: "Base",
    collectionRate: 1,
    collectionDelayMonths: 0,
    expenseMultiplier: 1,
  },
  {
    code: "prudent",
    label: "Prudent",
    collectionRate: 0.9,
    collectionDelayMonths: 1,
    expenseMultiplier: 1,
  },
  {
    code: "stress",
    label: "Stress",
    collectionRate: 0.75,
    collectionDelayMonths: 1,
    expenseMultiplier: 1.1,
  },
];

function monthlyPayrollCost(store: DafStore, monthKey: string): number {
  return socialDisbursementsForMonth(store, monthKey);
}

function monthlyPrelevements(store: DafStore): number {
  return store.recurringPayments
    .filter((p) => p.active && p.periodicity !== "ponctuel")
    .reduce((s, p) => {
      if (p.periodicity === "trimestriel") return s + p.amountTtc / 3;
      if (p.periodicity === "annuel") return s + p.amountTtc / 12;
      return s + p.amountTtc;
    }, 0);
}

function invoiceDueMonth(store: DafStore, invoice: ClientInvoice): string {
  const explicitDue = (invoice.dueDate || "").slice(0, 7);
  if (explicitDue) return explicitDue;

  const invoiceDate = new Date(invoice.date || "");
  if (Number.isNaN(invoiceDate.getTime())) return currentMonthKey();
  const client = (invoice.client || "").trim().toLocaleLowerCase("fr");
  const terms = store.clientTerms.find(
    (term) => term.active && term.clientName.trim().toLocaleLowerCase("fr") === client,
  );
  return formatDate(addDays(invoiceDate, terms?.delayDays ?? 0), "yyyy-MM");
}

function encaissementsForMonth(store: DafStore, monthKey: string, scenario: TresoScenario): number {
  return store.clientInvoices
    .filter((inv) => {
      if (inv.status === "paye") return false;
      const due = invoiceDueMonth(store, inv);
      const dueOrCurrent = due && due > currentMonthKey() ? due : currentMonthKey();
      const projectedDue = addMonthsKey(dueOrCurrent, scenario.collectionDelayMonths);
      return projectedDue === monthKey;
    })
    .reduce(
      (s, inv) =>
        s +
        (inv.remainingAmountTtc ?? inv.amountTtc ?? inv.amountHt ?? 0) * scenario.collectionRate,
      0,
    );
}

function opexForMonth(store: DafStore, monthKey: string): number {
  const forecast = store.forecastOpex
    .filter((l) => l.monthKey === monthKey)
    .reduce((s, l) => s + l.amount, 0);
  const suppliers = store.supplierInvoices
    .filter((inv) => {
      const s = (inv.status || "").toLowerCase();
      if (s === "paid" || s === "paye" || s === "cancelled" || s === "annule") return false;
      return (inv.dueDate || "").slice(0, 7) === monthKey;
    })
    .reduce((s, inv) => s + (inv.remainingAmountTtc ?? inv.amountTtc ?? 0), 0);
  return forecast + suppliers;
}

function ccaNetForMonth(store: DafStore, monthKey: string): number {
  return store.ccaForecast
    .filter((c) => c.monthKey === monthKey)
    .reduce((s, c) => s + (c.kind === "apport" ? c.amount : -c.amount), 0);
}

function monthlyCostKillingSaving(store: DafStore): number {
  return store.costKillingLevers
    .filter((l) => l.active)
    .reduce((s, l) => s + l.expectedMonthlySaving, 0);
}

function estimateTva(store: DafStore, encaissements: number, depenses: number): number {
  const rate = store.settings.tvaStandardRate;
  const collected = (encaissements / (1 + rate)) * rate;
  const deductible = (depenses / (1 + rate)) * rate;
  return collected - deductible;
}

export function buildTresoForecast(store: DafStore, months = 7): TresoMonthRow[] {
  return buildTresoForecastScenario(store, "base", currentMonthKey(), months);
}

export function buildTresoForecastFrom(
  store: DafStore,
  startMonth: string,
  months: number,
): TresoMonthRow[] {
  return buildTresoForecastScenario(store, "base", startMonth, months);
}

export function getTresoScenario(code: TresoScenarioCode): TresoScenario {
  return TRESO_SCENARIOS.find((scenario) => scenario.code === code) ?? TRESO_SCENARIOS[0]!;
}

/** Solde d’ouverture : Pennylane (bankBalance) ou saisie manuelle. */
export function resolveTresoOpeningBalance(store: DafStore): number {
  const hasPennylane = Boolean(store.lastSyncAt || store.bankRefreshedAt);
  if (store.tresoOpeningUsePennylane !== false && hasPennylane) {
    return store.bankBalance ?? 0;
  }
  return store.tresoOpeningBalance || store.bankBalance || 0;
}

export function tresoOpeningSourceLabel(store: DafStore): string {
  const hasPennylane = Boolean(store.lastSyncAt || store.bankRefreshedAt);
  if (store.tresoOpeningUsePennylane !== false && hasPennylane) {
    const when = store.bankRefreshedAt
      ? new Date(store.bankRefreshedAt).toLocaleDateString("fr-FR")
      : store.lastSyncAt
        ? new Date(store.lastSyncAt).toLocaleDateString("fr-FR")
        : "—";
    return `Solde Pennylane au ${when}`;
  }
  return "Solde saisi manuellement";
}

export type CashRunway = {
  fluxNetMoyen: number;
  runwayMonths: number | null;
  growing: boolean;
  tone: "good" | "warn" | "bad" | "default";
  label: string;
  hint: string;
};

/** Runway cash sur le rythme des 3 derniers mois de flux bancaires. */
export function buildCashRunway(store: DafStore): CashRunway {
  const txs = store.bankTransactions ?? [];
  const now = new Date();
  const buckets = new Map<string, number>();
  for (let i = 1; i <= 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    buckets.set(key, 0);
  }
  for (const tx of txs) {
    const mk = (tx.date || "").slice(0, 7);
    if (!buckets.has(mk)) continue;
    buckets.set(mk, (buckets.get(mk) ?? 0) + (tx.amount ?? 0));
  }
  const values = [...buckets.values()];
  const fluxNetMoyen = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
  const solde = store.bankBalance ?? 0;
  const hint = "au rythme des 3 derniers mois";

  if (fluxNetMoyen >= 0) {
    return {
      fluxNetMoyen,
      runwayMonths: null,
      growing: true,
      tone: "good",
      label: "Flux net positif",
      hint: "trésorerie en croissance",
    };
  }

  const burn = Math.abs(fluxNetMoyen);
  const runwayMonths = burn > 0 ? solde / burn : null;
  const tone =
    runwayMonths == null
      ? "default"
      : runwayMonths > 6
        ? "good"
        : runwayMonths >= 3
          ? "warn"
          : "bad";

  return {
    fluxNetMoyen,
    runwayMonths,
    growing: false,
    tone,
    label: runwayMonths != null ? `${runwayMonths.toFixed(1).replace(".", ",")} mois` : "—",
    hint,
  };
}

export type WeeklyOutlookItem = {
  id: string;
  label: string;
  amount: number;
  kind: "supplier" | "social" | "tva" | "other";
};

export type WeeklyOutlookWeek = {
  id: string;
  label: string;
  total: number;
  items: WeeklyOutlookItem[];
};

export function buildWeeklyOutlook(store: DafStore, weeksAhead = 4): WeeklyOutlookWeek[] {
  const schedule = buildSupplierSchedule(store.supplierInvoices);
  const weeks = schedule.nextFourWeeks.slice(0, weeksAhead).map((period, idx) => {
    const items: WeeklyOutlookItem[] = period.invoices.map((inv) => ({
      id: inv.id,
      label: inv.supplier || inv.number || "Fournisseur",
      amount: inv.remainingAmountTtc ?? inv.amountTtc ?? 0,
      kind: "supplier" as const,
    }));

    // URSSAF approximatif le 15 du mois courant si la semaine le contient.
    const socialMonth = socialDisbursementsForMonth(store, currentMonthKey());
    const mid = `${currentMonthKey()}-15`;
    if (mid >= period.start && mid <= period.end && socialMonth > 0 && idx === 0) {
      items.push({
        id: "social-urssaf",
        label: "Social / URSSAF (estim.)",
        amount: socialMonth * 0.35,
        kind: "social",
      });
    }

    const total = items.reduce((s, i) => s + i.amount, 0);
    return {
      id: period.id,
      label: `S+${idx + 1}`,
      total,
      items,
    };
  });
  return weeks;
}

export function summarizeTresoForecast(
  rows: TresoMonthRow[],
  threshold: number,
): {
  lowest: TresoMonthRow;
  lowMonths: TresoMonthRow[];
  fundingNeed: number;
} {
  const lowest = rows.reduce(
    (min, row) => (row.closing < min.closing ? row : min),
    rows[0] ?? {
      monthKey: currentMonthKey(),
      opening: 0,
      encaissements: 0,
      opex: 0,
      prelevements: 0,
      social: 0,
      ccaNet: 0,
      tva: 0,
      closing: 0,
      afterCostKilling: 0,
    },
  );
  const lowMonths = rows.filter((row) => row.closing < threshold);
  return {
    lowest,
    lowMonths,
    fundingNeed: Math.max(0, threshold - lowest.closing),
  };
}

export function buildTresoForecastScenario(
  store: DafStore,
  scenarioCode: TresoScenarioCode,
  startMonth = currentMonthKey(),
  months = 7,
): TresoMonthRow[] {
  const scenario = getTresoScenario(scenarioCode);
  const keys = monthKeysFrom(startMonth, months);
  const saving = monthlyCostKillingSaving(store);
  let opening = resolveTresoOpeningBalance(store);
  let openingAfterCostKilling = opening;
  let remainingTvaCredit = Math.max(0, store.settings.tvaCreditReported);
  const rows: TresoMonthRow[] = [];

  for (const monthKey of keys) {
    const encaissements = encaissementsForMonth(store, monthKey, scenario);
    const opex = opexForMonth(store, monthKey) * scenario.expenseMultiplier;
    const prelevements = monthlyPrelevements(store) * scenario.expenseMultiplier;
    const social = monthlyPayrollCost(store, monthKey) * scenario.expenseMultiplier;
    const ccaNet = ccaNetForMonth(store, monthKey);
    const depenses = opex + prelevements + social;
    const grossTva = estimateTva(store, encaissements, depenses);
    const tva = Math.max(0, grossTva - remainingTvaCredit);
    remainingTvaCredit = Math.max(0, remainingTvaCredit - grossTva);
    const closing =
      opening + encaissements - opex - prelevements - social + ccaNet - Math.max(0, tva);
    const afterCostKilling =
      openingAfterCostKilling +
      encaissements -
      opex -
      prelevements -
      social +
      ccaNet -
      Math.max(0, tva) +
      saving;
    rows.push({
      monthKey,
      opening,
      encaissements,
      opex,
      prelevements,
      social,
      ccaNet,
      tva,
      closing,
      afterCostKilling,
    });
    opening = closing;
    openingAfterCostKilling = afterCostKilling;
  }
  return rows;
}

export function situationKpis(store: DafStore) {
  const month = currentMonthKey();
  const prev = addMonthsKey(month, -1);
  const tb = store.trialBalanceByMonth[prev] ??
    store.trialBalanceByMonth[month] ?? {
      produits: 0,
      charges: 0,
    };
  const impayes = store.clientInvoices
    .filter((i) => i.status === "en_retard")
    .reduce((s, i) => s + (i.amountTtc ?? i.amountHt ?? 0), 0);
  const aVenir = store.clientInvoices
    .filter((i) => i.status === "a_venir")
    .reduce((s, i) => s + (i.amountTtc ?? i.amountHt ?? 0), 0);
  const garantie = store.clientInvoices
    .filter((i) => i.status === "garantie")
    .reduce((s, i) => s + (i.amountTtc ?? i.amountHt ?? 0), 0);
  const facture = store.clientInvoices.reduce((s, i) => s + (i.amountTtc ?? i.amountHt ?? 0), 0);
  const encaissYtd = store.clientInvoices
    .filter((i) => i.status === "paye")
    .reduce((s, i) => s + (i.amountTtc ?? i.amountHt ?? 0), 0);
  const decaissYtd = store.supplierInvoices.reduce((s, i) => s + (i.amountTtc ?? 0), 0);

  const months = getPnlBudgetMonths(store.settings);
  const focus = months.filter((m) => m <= month).at(-1) ?? month;
  const ytdMonths = ytdThroughMonth(months, focus);
  const { lines } = buildPnLReport(
    store.trialBalanceRowsByMonth ?? {},
    months,
    mergeSocialIntoStoreOverrides(store, months),
    store.pnlCustomLines ?? [],
  );
  const produitsLine = lines.find((l) => l.id === "total_produits");
  const chargesLine = lines.find((l) => l.id === "total_charges_exploitation");
  const resultatLine = lines.find((l) => l.id === "resultat_avant_is");
  const produitsYtd = produitsLine
    ? monthTotalThrough(produitsLine.realised, ytdMonths)
    : Object.values(store.trialBalanceByMonth).reduce((s, m) => s + m.produits, 0);
  const chargesYtd = chargesLine
    ? monthTotalThrough(chargesLine.realised, ytdMonths)
    : Object.values(store.trialBalanceByMonth).reduce((s, m) => s + m.charges, 0);
  const resultatYtd = resultatLine
    ? monthTotalThrough(resultatLine.realised, ytdMonths)
    : produitsYtd - chargesYtd;
  const resultatMois = resultatLine
    ? (resultatLine.realised[focus] ?? 0)
    : tb.produits - tb.charges;

  return {
    tresorerie: store.bankBalance,
    encaissementsYtd: encaissYtd,
    decaissementsYtd: decaissYtd,
    fluxNet: encaissYtd - decaissYtd,
    impayes,
    aVenir,
    garantie,
    facture,
    produitsYtd,
    chargesYtd,
    resultatYtd,
    resultatMois,
    alert: store.bankBalance < store.settings.alertTresoThreshold,
  };
}
