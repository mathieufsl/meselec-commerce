import { labelMonth } from "@/finance/lib/format";
import type { DashboardSnapshot } from "@/finance/lib/dafTypes";
import type {
  ReelVsBudgetRow,
  SortieRow,
  TableauDeBord,
  TresoEvolutionRow,
} from "@/finance/lib/dashboardTableauDeBord";

/** Période tableau de bord Excel : janvier → juin 2026. */
export const DASHBOARD_MONTHS = [
  "2026-01",
  "2026-02",
  "2026-03",
  "2026-04",
  "2026-05",
  "2026-06",
] as const;

export const DASHBOARD_FOCUS_MONTH = "2026-06";

/** Solde de trésorerie avant janvier 2026 (dérivé de la 1ʳᵉ ligne Excel). */
export const DASHBOARD_TRESO_OPENING_BEFORE_JAN = 12_395;

function monthLabelLong(monthKey: string): string {
  const [y = 1970, m = 1] = monthKey.split("-").map(Number);
  const raw = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "long" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

const TRESO_RAW = [
  {
    monthKey: "2026-01",
    encaissements: 20_405,
    decaissements: 29_932,
    fluxNet: -9_527,
    tresorerie: 2_868,
  },
  {
    monthKey: "2026-02",
    encaissements: 24_131,
    decaissements: 23_010,
    fluxNet: 1_121,
    tresorerie: -314,
  },
  {
    monthKey: "2026-03",
    encaissements: 29_859,
    decaissements: 25_177,
    fluxNet: 4_682,
    tresorerie: 1_449,
  },
  {
    monthKey: "2026-04",
    encaissements: 24_549,
    decaissements: 28_213,
    fluxNet: -3_664,
    tresorerie: 1_845,
  },
  {
    monthKey: "2026-05",
    encaissements: 22_350,
    decaissements: 20_578,
    fluxNet: 1_772,
    tresorerie: 2_832,
  },
  {
    monthKey: "2026-06",
    encaissements: 24_058,
    decaissements: 23_563,
    fluxNet: 495,
    tresorerie: 736,
  },
] as const;

export function createEmptyDashboardSnapshot(societeCode?: string): DashboardSnapshot {
  const months = [...DASHBOARD_MONTHS];
  const zeroMonths = months.map((monthKey) => ({
    monthKey,
    monthLabel: monthLabelLong(monthKey),
    encaissements: 0,
    decaissements: 0,
    fluxNet: 0,
    tresorerie: 0,
  }));
  const juinBudget = {
    "Chiffre d'affaires": null,
    Encaissements: null,
    Décaissements: null,
    "Masse salariale": null,
    "Flux net d'exploitation": null,
  } as const;

  return {
    months,
    focusMonth: DASHBOARD_FOCUS_MONTH,
    periodLabel: societeCode ? `Aucune donnée importée — ${societeCode}` : "Aucune donnée",
    kpis: {
      ca6m: 0,
      charges6m: 0,
      masseSalariale6m: 0,
      masseSalarialePctCa: 0,
      tresorerie: 0,
      tresorerieDateLabel: "",
      fluxNet6m: 0,
    },
    tresoEvolution: zeroMonths,
    juinReel: [
      { indicateur: "Chiffre d'affaires", reel: 0 },
      { indicateur: "Encaissements", reel: 0 },
      { indicateur: "Décaissements", reel: 0 },
      { indicateur: "Masse salariale", reel: 0 },
      { indicateur: "Flux net d'exploitation", reel: 0 },
    ],
    juinBudget: { ...juinBudget },
    sorties: [],
    totalSorties: 0,
  };
}

/** Snapshot Excel MESELEC — source de vérité du tableau de bord. */
export function createDefaultDashboardSnapshot(): DashboardSnapshot {
  return {
    months: [...DASHBOARD_MONTHS],
    focusMonth: DASHBOARD_FOCUS_MONTH,
    periodLabel: "6 mois",
    kpis: {
      ca6m: 140_473,
      charges6m: 150_473,
      masseSalariale6m: 75_006,
      masseSalarialePctCa: 0.53,
      tresorerie: 736,
      tresorerieDateLabel: "30/06",
      fluxNet6m: -6_685,
    },
    tresoEvolution: TRESO_RAW.map((row) => ({
      ...row,
      monthLabel: monthLabelLong(row.monthKey),
    })),
    juinReel: [
      { indicateur: "Chiffre d'affaires", reel: 23_225 },
      { indicateur: "Encaissements", reel: 24_058 },
      { indicateur: "Décaissements", reel: 23_563 },
      { indicateur: "Masse salariale", reel: 12_107 },
      { indicateur: "Flux net d'exploitation", reel: 495 },
    ],
    juinBudget: {
      "Chiffre d'affaires": null,
      Encaissements: null,
      Décaissements: null,
      "Masse salariale": null,
      "Flux net d'exploitation": null,
    },
    sorties: [
      { id: "masse", label: "Masse salariale", amount: 75_006, pct: 0.44 },
      { id: "cl62", label: "Autres services ext. Cl.62", amount: 36_982, pct: 0.22 },
      { id: "cl61", label: "Services extérieurs Cl.61", amount: 25_210, pct: 0.15 },
      { id: "fiscal", label: "Décaissements fiscaux TVA/IR", amount: 15_988, pct: 0.09 },
      { id: "cl60", label: "Achats Cl.60", amount: 10_434, pct: 0.06 },
      { id: "capex", label: "Investissements CAPEX", amount: 4_001, pct: 0.02 },
      { id: "cl65", label: "Autres charges Cl.65", amount: 2_738, pct: 0.02 },
    ],
    totalSorties: 170_359,
  };
}

export function mergeDashboardSnapshots(snapshots: DashboardSnapshot[]): DashboardSnapshot {
  if (snapshots.length === 0) return createEmptyDashboardSnapshot();
  if (snapshots.length === 1) return snapshots[0]!;

  const months = snapshots[0]!.months;
  const kpis = snapshots.reduce(
    (acc, s) => ({
      ca6m: acc.ca6m + s.kpis.ca6m,
      charges6m: acc.charges6m + s.kpis.charges6m,
      masseSalariale6m: acc.masseSalariale6m + s.kpis.masseSalariale6m,
      fluxNet6m: acc.fluxNet6m + s.kpis.fluxNet6m,
      tresorerie: acc.tresorerie + s.kpis.tresorerie,
      masseSalarialePctCa: 0,
      tresorerieDateLabel: s.kpis.tresorerieDateLabel,
    }),
    {
      ca6m: 0,
      charges6m: 0,
      masseSalariale6m: 0,
      fluxNet6m: 0,
      tresorerie: 0,
      masseSalarialePctCa: 0,
      tresorerieDateLabel: "",
    },
  );
  kpis.masseSalarialePctCa = kpis.ca6m > 0 ? kpis.masseSalariale6m / kpis.ca6m : 0;

  const tresoByMonth = new Map<string, TresoEvolutionRow>();
  for (const snapshot of snapshots) {
    for (const row of snapshot.tresoEvolution) {
      const prev = tresoByMonth.get(row.monthKey) ?? {
        monthKey: row.monthKey,
        monthLabel: row.monthLabel,
        encaissements: 0,
        decaissements: 0,
        fluxNet: 0,
        tresorerie: 0,
      };
      tresoByMonth.set(row.monthKey, {
        ...prev,
        encaissements: prev.encaissements + row.encaissements,
        decaissements: prev.decaissements + row.decaissements,
        fluxNet: prev.fluxNet + row.fluxNet,
        tresorerie: prev.tresorerie + row.tresorerie,
      });
    }
  }

  const juinByIndicateur = new Map<string, number>();
  for (const snapshot of snapshots) {
    for (const row of snapshot.juinReel) {
      juinByIndicateur.set(row.indicateur, (juinByIndicateur.get(row.indicateur) ?? 0) + row.reel);
    }
  }

  const sortiesById = new Map<string, SortieRow>();
  let totalSorties = 0;
  for (const snapshot of snapshots) {
    for (const row of snapshot.sorties) {
      const prev = sortiesById.get(row.id) ?? { ...row, amount: 0, pct: 0 };
      sortiesById.set(row.id, { ...prev, amount: prev.amount + row.amount });
      totalSorties += row.amount;
    }
  }
  const sorties = [...sortiesById.values()].map((row) => ({
    ...row,
    pct: totalSorties > 0 ? row.amount / totalSorties : 0,
  }));

  const juinBudget = { ...snapshots[0]!.juinBudget };

  return {
    months,
    focusMonth: snapshots[0]!.focusMonth,
    periodLabel: `Consolidé · ${snapshots.length} sociétés`,
    kpis,
    tresoEvolution: months
      .map((monthKey) => tresoByMonth.get(monthKey))
      .filter((row): row is TresoEvolutionRow => Boolean(row)),
    juinReel: [...juinByIndicateur.entries()].map(([indicateur, reel]) => ({ indicateur, reel })),
    juinBudget,
    sorties,
    totalSorties,
  };
}

export function buildTableauDeBordFromSnapshot(snapshot: DashboardSnapshot): TableauDeBord {
  const tresoEvolution: TresoEvolutionRow[] = snapshot.tresoEvolution;

  const reelVsBudget: ReelVsBudgetRow[] = snapshot.juinReel.map((row) => {
    const budget = snapshot.juinBudget[row.indicateur] ?? null;
    return {
      indicateur: row.indicateur,
      reel: row.reel,
      budget,
      ecart: budget != null ? row.reel - budget : null,
    };
  });

  const sorties: SortieRow[] = snapshot.sorties;

  return {
    months: snapshot.months,
    focusMonth: snapshot.focusMonth,
    periodLabel: snapshot.periodLabel,
    kpis: { ...snapshot.kpis },
    tresoEvolution,
    reelVsBudget,
    sorties,
    totalSorties: snapshot.totalSorties,
    barChartData: tresoEvolution.map((r) => ({
      month: labelMonth(r.monthKey),
      encaissements: r.encaissements,
      decaissements: r.decaissements,
    })),
  };
}

export function buildTableauDeBordFromSeed(): TableauDeBord {
  return buildTableauDeBordFromSnapshot(createDefaultDashboardSnapshot());
}
