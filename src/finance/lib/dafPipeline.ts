import type { DafStore } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildPnLReport } from "@/finance/lib/pnlEngine";
import { buildSocialEngine, mergeSocialIntoStoreOverrides } from "@/finance/lib/socialEngine";
import { buildTresoForecastFrom } from "@/finance/lib/tresoForecast";

/**
 * Pipeline unifié MESELEC : Social → P&L (classe 64) → Tréso.
 * Point d'entrée unique pour les écrans qui consomment le store DAF.
 */
export function buildDafPipeline(
  store: DafStore,
  options?: {
    pnlMonths?: string[];
    tresoStartMonth?: string;
    tresoMonths?: number;
  },
) {
  const pnlMonths = options?.pnlMonths ?? getPnlBudgetMonths(store.settings);
  const social = buildSocialEngine(store, pnlMonths);
  const pnlForecastOverrides = mergeSocialIntoStoreOverrides(store, pnlMonths);
  const pnl = buildPnLReport(
    store.trialBalanceRowsByMonth ?? {},
    pnlMonths,
    pnlForecastOverrides,
    store.pnlCustomLines ?? [],
  );

  const tresoStart = options?.tresoStartMonth ?? pnlMonths[0]!;
  const tresoMonths = options?.tresoMonths ?? pnlMonths.length;
  const treso = buildTresoForecastFrom(store, tresoStart, tresoMonths);

  return { social, pnl, pnlForecastOverrides, treso };
}

/** P&L avec overrides social fusionnés (remplace buildPnLReport direct). */
export function buildPnLReportForStore(
  store: DafStore,
  displayMonths?: string[],
) {
  const months = displayMonths ?? getPnlBudgetMonths(store.settings);
  const overrides = mergeSocialIntoStoreOverrides(store, months);
  return buildPnLReport(
    store.trialBalanceRowsByMonth ?? {},
    months,
    overrides,
    store.pnlCustomLines ?? [],
  );
}
