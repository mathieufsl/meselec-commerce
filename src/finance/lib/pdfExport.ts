import type { DafStore } from "@/finance/lib/dafTypes";
import { buildAgingAnalysis } from "@/finance/lib/agingAnalysis";
import { buildBfrAnalysis } from "@/finance/lib/bfrCalculation";
import { buildBudgetConsumption } from "@/finance/lib/budgetConsumption";
import { buildCashRunway, buildTresoForecast } from "@/finance/lib/tresoForecast";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";
import { fmtEuro, labelMonth } from "@/finance/lib/format";
import { DAF_SOCIETES } from "@/finance/lib/societes";

/** Export banquier via fenêtre imprimable (A4 / PDF navigateur). */
export function openBankerPdf(store: DafStore, societeLabel?: string) {
  const bfr = buildBfrAnalysis(store);
  const budget = buildBudgetConsumption(store);
  const runway = buildCashRunway(store);
  const aging = buildAgingAnalysis(store.clientInvoices);
  const forecast = buildTresoForecast(store, 3);
  const bank = bankBalanceHint(store.bankRefreshedAt);
  const title =
    societeLabel ||
    DAF_SOCIETES.find((s) => true)?.nom ||
    "MESELEC";

  const rowsAging = aging.buckets
    .map(
      (b) =>
        `<tr><td>${b.label}</td><td style="text-align:right">${fmtEuro(b.amountTtc)}</td><td style="text-align:right">${b.count}</td></tr>`,
    )
    .join("");

  const forecastRows = forecast
    .map(
      (r) =>
        `<tr><td>${labelMonth(r.monthKey)}</td><td style="text-align:right">${fmtEuro(r.closing)}</td></tr>`,
    )
    .join("");

  const bfrHist = bfr.history
    .map(
      (h) =>
        `<tr><td>${labelMonth(h.monthKey)}</td><td style="text-align:right">${fmtEuro(h.bfr)}</td></tr>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8"/>
<title>Synthèse financière — ${title}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Inter, system-ui, sans-serif; color: #12171b; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  h2 { font-size: 13px; margin: 18px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
  .meta { color: #667; margin-bottom: 16px; }
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; }
  .kpi .l { font-size: 10px; text-transform: uppercase; color: #667; font-weight: 600; }
  .kpi .v { font-size: 16px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 4px; border-bottom: 1px solid #eee; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; color: #667; }
  @media print { .noprint { display: none; } }
</style>
</head>
<body>
  <button class="noprint" onclick="window.print()" style="margin-bottom:12px;padding:8px 12px;">Imprimer / PDF</button>
  <h1>Synthèse financière — ${title}</h1>
  <p class="meta">Édité le ${new Date().toLocaleString("fr-FR")} · Solde banque ${bank.hint}</p>

  <div class="kpis">
    <div class="kpi"><div class="l">Trésorerie</div><div class="v">${fmtEuro(store.bankBalance)}</div></div>
    <div class="kpi"><div class="l">BFR</div><div class="v">${fmtEuro(bfr.bfr)}</div></div>
    <div class="kpi"><div class="l">Runway</div><div class="v">${runway.label}</div></div>
    <div class="kpi"><div class="l">CA / Résultat YTD</div><div class="v">${fmtEuro(budget.resultat.reelYtd)}</div></div>
    <div class="kpi"><div class="l">Budget résultat YTD</div><div class="v">${fmtEuro(budget.resultat.budgetYtd)}</div></div>
    <div class="kpi"><div class="l">Atterrissage</div><div class="v">${fmtEuro(budget.resultat.atterrissageConservatif)}</div></div>
  </div>

  <h2>Prévision trésorerie (3 mois)</h2>
  <table><thead><tr><th>Mois</th><th style="text-align:right">Solde fin</th></tr></thead><tbody>${forecastRows}</tbody></table>

  <h2>BFR — historique</h2>
  <p>Créances ${fmtEuro(bfr.creances)} − Dettes ${fmtEuro(bfr.dettes)} = <strong>${fmtEuro(bfr.bfr)}</strong></p>
  <table><thead><tr><th>Mois</th><th style="text-align:right">BFR</th></tr></thead><tbody>${bfrHist}</tbody></table>

  <h2>Balance âgée clients</h2>
  <table><thead><tr><th>Tranche</th><th style="text-align:right">Montant</th><th style="text-align:right">Nb</th></tr></thead><tbody>${rowsAging}</tbody></table>

  <script>window.onload = () => setTimeout(() => window.print(), 300);</script>
</body>
</html>`;

  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=1000");
  if (!win) return;
  win.document.write(html);
  win.document.close();
}
