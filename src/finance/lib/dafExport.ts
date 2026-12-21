import { fmtEuro, labelMonth } from "@/finance/lib/format";
import type { ChantierRow } from "@/finance/lib/chantiersEngine";
import type { ProjectPilotageRow } from "@/finance/lib/projectedCa";
import type { TresoMonthRow } from "@/finance/lib/tresoForecast";

function csvEscape(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
) {
  const lines = [
    headers.map(csvEscape).join(";"),
    ...rows.map((row) => row.map(csvEscape).join(";")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportChantiersCsv(rows: ChantierRow[]) {
  downloadCsv(
    `rmsfin-chantiers-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      "Code",
      "Affaire",
      "Client",
      "Factures",
      "CA HT",
      "CA projeté HT",
      "CA TTC",
      "Impayé",
      "Retard",
      "Encaissé",
    ],
    rows.map((row) => [
      row.code,
      row.label,
      row.client,
      row.invoiceCount,
      row.caFactureHt,
      row.caProjeteMoisHt,
      row.caFactureTtc,
      row.impayeTtc,
      row.enRetardTtc,
      row.encaisseTtc,
    ]),
  );
}

export function exportProjectPilotageCsv(rows: ProjectPilotageRow[], monthKey?: string) {
  downloadCsv(
    `rmsfin-production-${monthKey ?? "mois"}-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      "Affaire",
      "Client",
      "Statut",
      "CA signé HT",
      "Facturé HT",
      "Reste à facturer",
      "CA projeté mois",
      "CA réalisé mois",
      "Coût mois",
      "Coût cible",
      "Marge cible",
    ],
    rows.map((row) => [
      row.label,
      row.client,
      row.statut,
      row.caSigneHt,
      row.caFactureHt,
      row.resteAFacturerHt,
      row.caProjeteMoisHt,
      row.caRealiseMoisHt,
      row.coutMois,
      row.coutCibleHt,
      row.margeCibleHt,
    ]),
  );
}

export function exportTresoForecastCsv(rows: TresoMonthRow[], scenarioLabel: string) {
  downloadCsv(
    `rmsfin-previsions-${scenarioLabel.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      "Mois",
      "Solde début",
      "Encaissements",
      "Décaiss. exploit.",
      "Prélèvements",
      "Social",
      "CCA net",
      "TVA nette",
      "Solde fin",
      "Après cost-killing",
    ],
    rows.map((row) => [
      labelMonth(row.monthKey),
      row.opening,
      row.encaissements,
      -row.opex,
      -row.prelevements,
      -row.social,
      row.ccaNet,
      -Math.max(0, row.tva),
      row.closing,
      row.afterCostKilling,
    ]),
  );
}

export function formatFundingNeedHint(need: number, monthKey: string): string {
  if (need <= 0) return "Aucun besoin sur l’horizon";
  return `${fmtEuro(need)} avant ${labelMonth(monthKey)}`;
}
