import type { DafStore } from "@/finance/lib/dafTypes";
import { buildAgingAnalysis } from "@/finance/lib/agingAnalysis";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";
import { buildBfrAnalysis } from "@/finance/lib/bfrCalculation";
import { buildBudgetConsumption } from "@/finance/lib/budgetConsumption";
import { buildDafAlerts, buildMorningBrief } from "@/finance/lib/morningBrief";
import { buildAnomalies } from "@/finance/lib/anomalyDetection";
import { buildCollectionCalendar } from "@/finance/lib/dsoCalculation";
import { buildSupplierSchedule } from "@/finance/lib/supplierSchedule";
import { buildCashRunway, buildWeeklyOutlook } from "@/finance/lib/tresoForecast";
import { fmtEuro } from "@/finance/lib/format";

export type BriefingData = {
  bank: {
    balance: number;
    hint: string;
    stale: boolean;
    sparkline: number[];
  };
  week: {
    sorties: number;
    entrees: number;
    net: number;
  };
  alerts: Array<{
    id: string;
    severity: string;
    title: string;
    detail: string;
    href?: string | undefined;
  }>;
  pnl: {
    resultatYtd: number;
    budgetYtd: number;
    pct: number;
  };
  runway: ReturnType<typeof buildCashRunway>;
  bfr: ReturnType<typeof buildBfrAnalysis>;
  brief: ReturnType<typeof buildMorningBrief>;
};

export function buildBriefing(store: DafStore): BriefingData {
  const bankHint = bankBalanceHint(store.bankRefreshedAt);
  const txs = [...(store.bankTransactions ?? [])]
    .filter((t) => t.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last30 = txs.slice(-30).map((t) => t.amount);
  // Sparkline solde cumulatif approximatif depuis les 30 derniers mouvements.
  let running = store.bankBalance;
  const sparkReversed: number[] = [running];
  for (let i = txs.length - 1; i >= Math.max(0, txs.length - 29); i--) {
    running -= txs[i]!.amount;
    sparkReversed.push(running);
  }
  const sparkline = sparkReversed.reverse();

  const weekly = buildWeeklyOutlook(store, 1);
  const collections = buildCollectionCalendar(store, 7);
  const sorties =
    weekly[0]?.total ??
    buildSupplierSchedule(store.supplierInvoices).nextFourWeeks[0]?.amountTtc ??
    0;
  const entrees = collections.slice(0, 1).reduce((s, w) => s + w.amountTtc, 0);

  const budget = buildBudgetConsumption(store);
  const pct =
    budget.resultat.budgetYtd !== 0
      ? (budget.resultat.reelYtd / budget.resultat.budgetYtd) * 100
      : 0;

  const alerts = [
    ...buildDafAlerts(store).map((a) => ({
      id: a.id,
      severity: a.severity,
      title: a.title,
      detail: a.detail,
      href: a.href,
    })),
    ...buildAnomalies(store)
      .filter((a) => a.severity !== "info")
      .slice(0, 6)
      .map((a) => ({
        id: a.id,
        severity: a.severity,
        title: a.title,
        detail: a.detail,
        href: "/finance/situation",
      })),
  ];

  const aging = buildAgingAnalysis(store.clientInvoices);
  if (aging.buckets.find((b) => b.id === "90+" && b.amountTtc > 0)) {
    const b = aging.buckets.find((x) => x.id === "90+")!;
    alerts.unshift({
      id: "aging-90",
      severity: "critical",
      title: "Impayés +90 j",
      detail: `${fmtEuro(b.amountTtc)} · ${b.count} facture(s)`,
      href: "/finance/postes/clients",
    });
  }

  return {
    bank: {
      balance: store.bankBalance,
      hint: bankHint.hint,
      stale: bankHint.stale,
      sparkline: sparkline.length >= 2 ? sparkline : last30,
    },
    week: { sorties, entrees, net: entrees - sorties },
    alerts,
    pnl: {
      resultatYtd: budget.resultat.reelYtd,
      budgetYtd: budget.resultat.budgetYtd,
      pct,
    },
    runway: buildCashRunway(store),
    bfr: buildBfrAnalysis(store),
    brief: buildMorningBrief(store),
  };
}
