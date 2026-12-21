import type { DafStore } from "@/finance/lib/dafTypes";
import { buildTableauDeBord } from "@/finance/lib/dashboardTableauDeBord";
import { DAF_SOCIETE_BY_ID } from "@/finance/lib/societes";

export type SocieteContribution = {
  societeId: string;
  code: string;
  label: string;
  ca: number;
  charges: number;
  tresorerie: number;
  caShare: number;
  chargesShare: number;
  tresoShare: number;
};

export function buildSocieteContributions(
  slices: Array<{ societeId: string; store: DafStore }>,
): SocieteContribution[] {
  const rows = slices.map(({ societeId, store }) => {
    const dash = buildTableauDeBord(store);
    const societe = DAF_SOCIETE_BY_ID[societeId];
    return {
      societeId,
      code: societe?.code ?? societeId.slice(0, 8),
      label: societe?.nom ?? societe?.code ?? "Société",
      ca: dash.kpis.ca6m,
      charges: dash.kpis.charges6m,
      tresorerie: dash.kpis.tresorerie,
      caShare: 0,
      chargesShare: 0,
      tresoShare: 0,
    };
  });
  const totCa = rows.reduce((s, r) => s + r.ca, 0);
  const totCh = rows.reduce((s, r) => s + r.charges, 0);
  const totTr = rows.reduce((s, r) => s + Math.abs(r.tresorerie), 0);
  for (const r of rows) {
    r.caShare = totCa > 0 ? r.ca / totCa : 0;
    r.chargesShare = totCh > 0 ? r.charges / totCh : 0;
    r.tresoShare = totTr > 0 ? Math.abs(r.tresorerie) / totTr : 0;
  }
  return rows;
}

export function formatContributionHint(
  rows: SocieteContribution[],
  field: "caShare" | "chargesShare" | "tresoShare",
): string {
  return rows
    .map((r) => `${r.code}: ${Math.round(r[field] * 100)}%`)
    .join(" · ");
}
