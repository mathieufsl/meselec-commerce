import type { DafStore } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { currentMonthKey } from "@/finance/lib/format";
import { monthTotalThrough } from "@/finance/lib/pnlEngine";

export type BudgetConsumption = {
  moisEcoules: number;
  moisExercice: number;
  tauxTemps: number;
  charges: {
    reelYtd: number;
    budgetYtd: number;
    budgetAnnuel: number;
    tauxConsommation: number;
    ecartRythme: number;
    atterrissageConservatif: number;
    atterrissageTendanciel: number;
  };
  resultat: {
    reelYtd: number;
    budgetYtd: number;
    budgetAnnuel: number;
    tauxConsommation: number;
    ecartRythme: number;
    atterrissageConservatif: number;
    atterrissageTendanciel: number;
  };
};

export function buildBudgetConsumption(store: DafStore): BudgetConsumption {
  const months = getPnlBudgetMonths(store.settings);
  const focus = months.filter((m) => m <= currentMonthKey()).at(-1) ?? currentMonthKey();
  const ytdMonths = months.filter((m) => m <= focus);
  const moisEcoules = Math.max(1, ytdMonths.length);
  const moisExercice = Math.max(1, months.length);
  const tauxTemps = (moisEcoules / moisExercice) * 100;

  const { lines } = buildPnLReportForStore(store, months);
  const chargesLine = lines.find((l) => l.id === "total_charges_exploitation");
  const resultatLine = lines.find((l) => l.id === "resultat_avant_is");

  const pack = (lineId: "charges" | "resultat") => {
    const line = lineId === "charges" ? chargesLine : resultatLine;
    const reelYtd = line ? monthTotalThrough(line.realised, ytdMonths) : 0;
    const budgetYtd = line ? monthTotalThrough(line.planned, ytdMonths) : 0;
    const budgetAnnuel = line ? monthTotalThrough(line.planned, months) : 0;
    const tauxConsommation = budgetAnnuel !== 0 ? (reelYtd / budgetAnnuel) * 100 : 0;
    const ecartRythme = tauxConsommation - tauxTemps;
    const atterrissageConservatif = reelYtd + (budgetAnnuel - budgetYtd);
    const atterrissageTendanciel =
      moisEcoules > 0 ? (reelYtd / moisEcoules) * moisExercice : reelYtd;
    return {
      reelYtd,
      budgetYtd,
      budgetAnnuel,
      tauxConsommation,
      ecartRythme,
      atterrissageConservatif,
      atterrissageTendanciel,
    };
  };

  return {
    moisEcoules,
    moisExercice,
    tauxTemps,
    charges: pack("charges"),
    resultat: pack("resultat"),
  };
}
