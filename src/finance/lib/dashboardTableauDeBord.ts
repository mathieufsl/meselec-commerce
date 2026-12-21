import type { ClientInvoice, DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import {
  buildTableauDeBordFromSnapshot,
  createDefaultDashboardSnapshot,
} from "@/finance/data/dashboardTableauDeBordSeed";
import {
  accountNumberForMapping,
  monthTotalThrough,
  trialBalanceMovement,
} from "@/finance/lib/pnlEngine";

export type TresoEvolutionRow = {
  monthKey: string;
  monthLabel: string;
  encaissements: number;
  decaissements: number;
  fluxNet: number;
  tresorerie: number;
};

export type ReelVsBudgetRow = {
  indicateur: string;
  reel: number;
  budget: number | null;
  ecart: number | null;
};

export type SortieRow = {
  id: string;
  label: string;
  amount: number;
  pct: number;
};

export type TableauDeBord = {
  months: string[];
  focusMonth: string;
  periodLabel: string;
  kpis: {
    ca6m: number;
    charges6m: number;
    masseSalariale6m: number;
    masseSalarialePctCa: number;
    tresorerie: number;
    tresorerieDateLabel: string;
    fluxNet6m: number;
  };
  tresoEvolution: TresoEvolutionRow[];
  reelVsBudget: ReelVsBudgetRow[];
  sorties: SortieRow[];
  totalSorties: number;
  barChartData: Array<{ month: string; encaissements: number; decaissements: number }>;
};

function monthLabelLong(monthKey: string): string {
  const [y = 1970, m = 1] = monthKey.split("-").map(Number);
  const raw = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "long" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Mois de l'année civile en cours jusqu'au mois courant. */
function yearToDateMonthKeys(year = new Date().getFullYear()): string[] {
  const now = new Date();
  const last = year === now.getFullYear() ? now.getMonth() + 1 : 12;
  const keys: string[] = [];
  for (let m = 1; m <= last; m++) {
    keys.push(`${year}-${String(m).padStart(2, "0")}`);
  }
  return keys;
}

function invoiceMonthKey(date?: string, fallback?: string): string | null {
  const raw = (date || fallback || "").trim();
  if (raw.length < 7) return null;
  return raw.slice(0, 7);
}

function clientAmountHt(inv: ClientInvoice): number {
  if (inv.amountHt != null && Number.isFinite(inv.amountHt)) return inv.amountHt;
  if (inv.amountTtc != null && inv.amountTva != null) return inv.amountTtc - inv.amountTva;
  if (inv.amountTtc != null) return inv.amountTtc / 1.2;
  return 0;
}

function isCancelledStatus(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "cancelled" || s === "annule" || s === "credit_note" || s === "draft";
}

function sumTbPrefix(
  store: DafStore,
  months: string[],
  prefix: string | ((n: string) => boolean),
): number {
  let total = 0;
  const match =
    typeof prefix === "string" ? (n: string) => n.startsWith(prefix) : prefix;
  for (const month of months) {
    for (const row of store.trialBalanceRowsByMonth[month] ?? []) {
      const n = accountNumberForMapping(row);
      if (!match(n)) continue;
      total += Math.abs(trialBalanceMovement(row));
    }
  }
  return total;
}

function buildSortiesFromTb(store: DafStore, months: string[]): { sorties: SortieRow[]; total: number } {
  const buckets: Array<{ id: string; label: string; test: (n: string) => boolean }> = [
    { id: "64", label: "Masse salariale", test: (n) => n.startsWith("64") },
    { id: "62", label: "Autres services ext. Cl.62", test: (n) => n.startsWith("62") },
    { id: "61", label: "Services extérieurs Cl.61", test: (n) => n.startsWith("61") },
    { id: "60", label: "Achats Cl.60", test: (n) => n.startsWith("60") },
    { id: "63", label: "Impôts et taxes Cl.63", test: (n) => n.startsWith("63") },
    { id: "65", label: "Autres charges Cl.65", test: (n) => n.startsWith("65") },
    {
      id: "6x",
      label: "Autres charges Cl.6",
      test: (n) => n.startsWith("6") && !/^6[0-5]/.test(n),
    },
  ];
  const amounts = Object.fromEntries(buckets.map((b) => [b.id, 0])) as Record<string, number>;
  for (const month of months) {
    for (const row of store.trialBalanceRowsByMonth[month] ?? []) {
      const n = accountNumberForMapping(row);
      if (!n.startsWith("6")) continue;
      const mv = Math.abs(trialBalanceMovement(row));
      const bucket = buckets.find((b) => b.test(n));
      if (bucket) amounts[bucket.id] = (amounts[bucket.id] ?? 0) + mv;
    }
  }
  const rows = buckets
    .map((b) => ({ id: b.id, label: b.label, amount: amounts[b.id] ?? 0, pct: 0 }))
    .filter((r) => r.amount > 0.5)
    .sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  for (const r of rows) r.pct = total > 0 ? r.amount / total : 0;
  return { sorties: rows, total };
}

function buildSortiesFromSuppliers(
  invoices: SupplierInvoice[],
  year: string,
): { sorties: SortieRow[]; total: number } {
  const byLabel = new Map<string, number>();
  for (const inv of invoices) {
    if (!(inv.date || "").startsWith(year)) continue;
    const label = inv.accountLabel || inv.supplier || "Fournisseurs";
    byLabel.set(label, (byLabel.get(label) ?? 0) + Math.abs(inv.amountTtc ?? 0));
  }
  const rows = [...byLabel.entries()]
    .map(([label, amount], i) => ({ id: `s${i}`, label, amount, pct: 0 }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  for (const r of rows) r.pct = total > 0 ? r.amount / total : 0;
  return { sorties: rows, total };
}

/** Tableau de bord construit depuis Pennylane (factures + balance + banque + txs). */
export function buildTableauDeBordFromPennylane(store: DafStore): TableauDeBord {
  const year = String(new Date().getFullYear());
  const months = yearToDateMonthKeys(Number(year));
  const focusMonth = months[months.length - 1]!;
  const displayMonths = months.length > 6 ? months.slice(-6) : months;

  const clients = store.clientInvoices.filter((inv) => !isCancelledStatus(inv.status));
  const suppliers = store.supplierInvoices;
  const txs = store.bankTransactions ?? [];

  // CA facturé HT année (comme home Pennylane).
  const caYtd = clients
    .filter((inv) => (inv.date || "").startsWith(year))
    .reduce((s, inv) => s + clientAmountHt(inv), 0);

  // Achats / charges : factures fournisseurs TTC année (aligné « Total achats » Pennylane).
  const achatsYtd = suppliers
    .filter((inv) => (inv.date || "").startsWith(year))
    .reduce((s, inv) => s + Math.abs(inv.amountTtc ?? 0), 0);
  const chargesTbYtd = sumTbPrefix(store, months, "6");
  const chargesKpi = achatsYtd > 0 ? achatsYtd : chargesTbYtd;

  const masseSalarialeYtd = sumTbPrefix(store, months, "64");

  // Trésorerie mensuelle depuis mouvements bancaires (montant > 0 = encaissement).
  const byMonth = new Map<string, { encaissements: number; decaissements: number }>();
  for (const m of months) byMonth.set(m, { encaissements: 0, decaissements: 0 });

  for (const tx of txs) {
    const mk = invoiceMonthKey(tx.date);
    if (!mk || !byMonth.has(mk)) continue;
    const row = byMonth.get(mk)!;
    if (tx.amount >= 0) row.encaissements += tx.amount;
    else row.decaissements += Math.abs(tx.amount);
  }

  const hasBankTxs = txs.length > 0;
  if (!hasBankTxs) {
    // Fallback factures si scope transactions absent.
    for (const inv of clients) {
      const mk = invoiceMonthKey(inv.date);
      if (!mk || !byMonth.has(mk)) continue;
      const amt = inv.amountTtc ?? clientAmountHt(inv);
      if (amt >= 0) byMonth.get(mk)!.encaissements += amt;
      else byMonth.get(mk)!.decaissements += Math.abs(amt);
    }
    for (const inv of suppliers) {
      const mk = invoiceMonthKey(inv.date, inv.dueDate);
      if (!mk || !byMonth.has(mk)) continue;
      byMonth.get(mk)!.decaissements += Math.abs(inv.amountTtc ?? 0);
    }
  }

  const fluxByMonth = months.map((monthKey) => {
    const row = byMonth.get(monthKey)!;
    return {
      monthKey,
      encaissements: row.encaissements,
      decaissements: row.decaissements,
      fluxNet: row.encaissements - row.decaissements,
    };
  });

  const closing = new Array<number>(months.length).fill(0);
  closing[closing.length - 1] = store.bankBalance ?? 0;
  for (let i = months.length - 2; i >= 0; i--) {
    closing[i] = closing[i + 1]! - fluxByMonth[i + 1]!.fluxNet;
  }

  const allEvolution: TresoEvolutionRow[] = months.map((monthKey, i) => ({
    monthKey,
    monthLabel: monthLabelLong(monthKey),
    encaissements: fluxByMonth[i]!.encaissements,
    decaissements: fluxByMonth[i]!.decaissements,
    fluxNet: fluxByMonth[i]!.fluxNet,
    tresorerie: closing[i]!,
  }));
  const tresoEvolution = allEvolution.filter((r) => displayMonths.includes(r.monthKey));

  const encaissementsYtd = fluxByMonth.reduce((s, r) => s + r.encaissements, 0);
  const decaissementsYtd = fluxByMonth.reduce((s, r) => s + r.decaissements, 0);
  const fluxNetYtd = encaissementsYtd - decaissementsYtd;

  const focusFlux = fluxByMonth.find((r) => r.monthKey === focusMonth) ?? {
    encaissements: 0,
    decaissements: 0,
    fluxNet: 0,
  };
  const focusCa = clients
    .filter((inv) => invoiceMonthKey(inv.date) === focusMonth)
    .reduce((s, inv) => s + clientAmountHt(inv), 0);
  const focusMasse = sumTbPrefix(store, [focusMonth], "64");

  const pnlMonths = getPnlBudgetMonths(store.settings);
  const ytdPnlMonths = pnlMonths.filter((m) => m <= focusMonth);
  const { lines: pnlLines } = buildPnLReportForStore(store, pnlMonths);
  const plannedYtd = (lineId: string) => {
    const line = pnlLines.find((l) => l.id === lineId);
    return line ? monthTotalThrough(line.planned, ytdPnlMonths) : null;
  };
  const plannedFocus = (lineId: string) => {
    const line = pnlLines.find((l) => l.id === lineId);
    return line ? (line.planned[focusMonth] ?? 0) : null;
  };
  const budgetCa = plannedFocus("total_produits") ?? plannedYtd("total_produits");
  const budgetCharges = plannedYtd("total_charges_exploitation");
  const budgetMasse = plannedYtd("struct_personnel");
  const budgetResultat = plannedYtd("resultat_avant_is");
  const reelResultat = caYtd - chargesKpi;
  const row = (
    indicateur: string,
    reel: number,
    budget: number | null,
  ): ReelVsBudgetRow => ({
    indicateur,
    reel,
    budget,
    ecart: budget != null ? reel - budget : null,
  });

  const reelVsBudget: ReelVsBudgetRow[] = [
    row("Chiffre d'affaires", focusCa, budgetCa),
    row("Charges d'exploitation", chargesKpi, budgetCharges),
    row("Masse salariale", focusMasse || masseSalarialeYtd, budgetMasse),
    row("Résultat avant IS", reelResultat, budgetResultat),
    row("Encaissements", focusFlux.encaissements, null),
    row("Décaissements", focusFlux.decaissements, null),
    row("Flux net d'exploitation", focusFlux.fluxNet, null),
  ];

  const hasTb = months.some((m) => (store.trialBalanceRowsByMonth[m]?.length ?? 0) > 0);
  const { sorties, total: totalSorties } = hasTb
    ? buildSortiesFromTb(store, months)
    : buildSortiesFromSuppliers(suppliers, year);

  const [fy, fm] = focusMonth.split("-").map(Number);
  const lastDay = new Date(fy!, fm!, 0).getDate();
  const tresorerieDateLabel = `${String(lastDay).padStart(2, "0")}/${String(fm).padStart(2, "0")}`;

  return {
    months: displayMonths,
    focusMonth,
    periodLabel: `Pennylane · année ${year}`,
    kpis: {
      ca6m: caYtd,
      charges6m: chargesKpi,
      masseSalariale6m: masseSalarialeYtd,
      masseSalarialePctCa: caYtd > 0 ? masseSalarialeYtd / caYtd : 0,
      tresorerie: store.bankBalance ?? 0,
      tresorerieDateLabel,
      fluxNet6m: fluxNetYtd,
    },
    tresoEvolution,
    reelVsBudget,
    sorties,
    totalSorties: hasTb ? totalSorties : chargesKpi,
    barChartData: tresoEvolution.map((r) => ({
      month: r.monthLabel.slice(0, 3),
      encaissements: r.encaissements,
      decaissements: r.decaissements,
    })),
  };
}

function hasPennylaneLiveData(store: DafStore): boolean {
  if (!store.lastSyncAt) return false;
  return (
    store.clientInvoices.length > 0 ||
    store.supplierInvoices.length > 0 ||
    (store.bankTransactions?.length ?? 0) > 0 ||
    Object.keys(store.trialBalanceRowsByMonth ?? {}).length > 0
  );
}

/** Tableau de bord : Pennylane live si sync, sinon snapshot Excel. */
export function buildTableauDeBord(store: DafStore): TableauDeBord {
  if (hasPennylaneLiveData(store)) {
    return buildTableauDeBordFromPennylane(store);
  }
  const snapshot = store.dashboardSnapshot ?? createDefaultDashboardSnapshot();
  const data = buildTableauDeBordFromSnapshot(snapshot);
  return {
    ...data,
    kpis: {
      ...data.kpis,
      tresorerie: store.bankBalance ?? data.kpis.tresorerie,
    },
  };
}
