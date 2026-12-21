import type { DafStore } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { currentMonthKey } from "@/finance/lib/format";
import { monthTotalThrough, ytdThroughMonth } from "@/finance/lib/pnlEngine";

export type FraisGenerauxKpi = {
  reel: number;
  budget: number;
  caReel: number;
  caBudget: number;
  tauxReel: number;
  tauxBudget: number;
  ecartPts: number;
  ecartMontant: number;
};

export type MasseSalarialeKpi = {
  reelErp: number;
  budget: number;
  ecart: number;
  ecartPct: number;
  byMonth: Array<{ monthKey: string; reel: number; budget: number }>;
};

function matchesAccountPrefix(
  line: { accountNumber?: string; id: string },
  prefixes: string[],
): boolean {
  const acc = line.accountNumber || "";
  const id = line.id || "";
  return prefixes.some((p) => acc.startsWith(p) || id.startsWith(`c${p}`) || id.startsWith(p));
}

function sumAccountPrefixes(
  lines: ReturnType<typeof buildPnLReportForStore>["lines"],
  months: string[],
  prefixes: string[],
  which: "realised" | "planned",
): number {
  let total = 0;
  for (const line of lines) {
    if (line.sumOf?.length) continue;
    if (!matchesAccountPrefix(line, prefixes)) continue;
    total += monthTotalThrough(which === "realised" ? line.realised : line.planned, months);
  }
  return total;
}

export function buildFraisGenerauxKpi(store: DafStore): FraisGenerauxKpi {
  const months = getPnlBudgetMonths(store.settings);
  const focus = months.filter((m) => m <= currentMonthKey()).at(-1) ?? currentMonthKey();
  const ytd = ytdThroughMonth(months, focus);
  const { lines } = buildPnLReportForStore(store, months);
  const produits = lines.find((l) => l.id === "total_produits");
  const caReel = produits ? monthTotalThrough(produits.realised, ytd) : 0;
  const caBudget = produits ? monthTotalThrough(produits.planned, ytd) : 0;
  const reel = sumAccountPrefixes(lines, ytd, ["61", "62", "63"], "realised");
  const budget = sumAccountPrefixes(lines, ytd, ["61", "62", "63"], "planned");
  const tauxReel = caReel > 0 ? (reel / caReel) * 100 : 0;
  const tauxBudget = caBudget > 0 ? (budget / caBudget) * 100 : 0;
  return {
    reel,
    budget,
    caReel,
    caBudget,
    tauxReel,
    tauxBudget,
    ecartPts: tauxReel - tauxBudget,
    ecartMontant: reel - budget,
  };
}

export function buildMasseSalarialeKpi(store: DafStore): MasseSalarialeKpi {
  const months = getPnlBudgetMonths(store.settings);
  const focus = months.filter((m) => m <= currentMonthKey()).at(-1) ?? currentMonthKey();
  const ytd = ytdThroughMonth(months, focus);
  const { lines } = buildPnLReportForStore(store, months);
  const personnel = lines.find((l) => l.id === "struct_personnel");
  const reelErp = personnel
    ? monthTotalThrough(personnel.realised, ytd)
    : sumAccountPrefixes(lines, ytd, ["64"], "realised");
  const budget = personnel
    ? monthTotalThrough(personnel.planned, ytd)
    : sumAccountPrefixes(lines, ytd, ["64"], "planned");
  const byMonth = ytd.map((m) => ({
    monthKey: m,
    reel: personnel?.realised[m] ?? 0,
    budget: personnel?.planned[m] ?? 0,
  }));
  const ecart = reelErp - budget;
  const ecartPct = budget !== 0 ? (ecart / Math.abs(budget)) * 100 : 0;
  return { reelErp, budget, ecart, ecartPct, byMonth };
}

/** Variation solde banque M vs M-1 à partir des transactions. */
export function buildBankTrend(store: DafStore): {
  delta: number;
  label: string;
  sparkline: number[];
} | null {
  const txs = store.bankTransactions ?? [];
  if (!txs.length) return null;
  const now = new Date();
  const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
  let cur = 0;
  let prev = 0;
  const byMonth = new Map<string, number>();
  for (const tx of txs) {
    const mk = (tx.date || "").slice(0, 7);
    if (!mk) continue;
    byMonth.set(mk, (byMonth.get(mk) ?? 0) + (tx.amount ?? 0));
    if (mk === curKey) cur += tx.amount ?? 0;
    if (mk === prevKey) prev += tx.amount ?? 0;
  }
  const keys = [...byMonth.keys()].sort().slice(-6);
  let running = store.bankBalance ?? 0;
  // Approximation sparkline : reconstruire à rebours depuis le solde actuel
  const spark: number[] = [];
  for (let i = keys.length - 1; i >= 0; i--) {
    spark.unshift(running);
    running -= byMonth.get(keys[i]!) ?? 0;
  }
  const monthLabel = prevDate.toLocaleDateString("fr-FR", { month: "short" });
  const delta = cur; // flux net du mois courant vs 0, plus utile que cur-prev pour "tendance mois"
  const vsPrev = cur - prev;
  return {
    delta: vsPrev,
    label: `${vsPrev >= 0 ? "↑ +" : "↓ "}${Math.round(Math.abs(vsPrev)).toLocaleString("fr-FR")} € vs ${monthLabel}`,
    sparkline: spark.length >= 2 ? spark : [store.bankBalance - Math.abs(cur), store.bankBalance],
  };
}

export type CashFlowTrend = {
  encaisseAvg3: number;
  decaisseAvg3: number;
  fluxNetAvg3: number;
  encaisseDeltaPct: number | null;
  label: string;
};

export function buildCashFlowTrend(store: DafStore): CashFlowTrend | null {
  const txs = store.bankTransactions ?? [];
  if (txs.length < 10) return null;
  const now = new Date();
  const monthFlux = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    let inAmt = 0;
    let outAmt = 0;
    for (const tx of txs) {
      if ((tx.date || "").slice(0, 7) !== key) continue;
      if (tx.amount >= 0) inAmt += tx.amount;
      else outAmt += Math.abs(tx.amount);
    }
    return { inAmt, outAmt, net: inAmt - outAmt };
  };
  const m0 = monthFlux(1);
  const m1 = monthFlux(2);
  const m2 = monthFlux(3);
  const m3 = monthFlux(4);
  const m4 = monthFlux(5);
  const m5 = monthFlux(6);
  const recent = [m0, m1, m2];
  const older = [m3, m4, m5];
  const encaisseAvg3 = recent.reduce((s, m) => s + m.inAmt, 0) / 3;
  const decaisseAvg3 = recent.reduce((s, m) => s + m.outAmt, 0) / 3;
  const fluxNetAvg3 = recent.reduce((s, m) => s + m.net, 0) / 3;
  const olderEnc = older.reduce((s, m) => s + m.inAmt, 0) / 3;
  const encaisseDeltaPct = olderEnc > 0 ? ((encaisseAvg3 - olderEnc) / olderEnc) * 100 : null;
  return {
    encaisseAvg3,
    decaisseAvg3,
    fluxNetAvg3,
    encaisseDeltaPct,
    label:
      fluxNetAvg3 >= 0
        ? `Cash generation : +${Math.round(fluxNetAvg3).toLocaleString("fr-FR")} €/mois`
        : `Cash burn : ${Math.round(fluxNetAvg3).toLocaleString("fr-FR")} €/mois`,
  };
}
