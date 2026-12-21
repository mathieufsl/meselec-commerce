import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { CartesianGrid, Legend, Line, LineChart, XAxis, YAxis } from "recharts";
import { AppShell, KpiStrip, Panel, amountTone } from "@/finance/components/daf/AppShell";
import { RecordCard, RecordCardList, ResponsiveRecords } from "@/finance/components/daf/Mobile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildAgingAnalysis } from "@/finance/lib/agingAnalysis";
import { buildAnomalies } from "@/finance/lib/anomalyDetection";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";
import { buildBfrAnalysis } from "@/finance/lib/bfrCalculation";
import { buildBudgetConsumption } from "@/finance/lib/budgetConsumption";
import { buildResultatSeries } from "@/finance/lib/chantiersEngine";
import { useDafStore } from "@/finance/lib/dafStore";
import { buildDso, buildCollectionCalendar, dsoTone } from "@/finance/lib/dsoCalculation";
import { currentMonthKey, fmtEuro, labelMonth } from "@/finance/lib/format";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { openBankerPdf } from "@/finance/lib/pdfExport";
import { categorySituation, monthTotalThrough, ytdThroughMonth } from "@/finance/lib/pnlEngine";
import {
  buildCashRunway,
  buildTresoForecast,
  situationKpis,
  summarizeTresoForecast,
} from "@/finance/lib/tresoForecast";
import { buildCashPassVerdict } from "@/finance/lib/upcomingPayments";
import {
  buildFraisGenerauxKpi,
  buildMasseSalarialeKpi,
  buildBankTrend,
} from "@/finance/lib/pilotageRatios";
import { CashPassPanel } from "@/finance/components/daf/CashPassPanel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/finance/situation")({
  component: SituationPage,
});

function SituationPage() {
  const store = useDafStore();
  const k = situationKpis(store);
  const forecast = useMemo(() => buildTresoForecast(store, 6), [store]);
  const { fundingNeed, lowest, lowMonths } = useMemo(
    () => summarizeTresoForecast(forecast, store.settings.alertTresoThreshold),
    [forecast, store.settings.alertTresoThreshold],
  );
  const forecastSeries = useMemo(
    () =>
      forecast.map((row) => ({
        month: labelMonth(row.monthKey),
        closing: row.closing,
        threshold: store.settings.alertTresoThreshold,
      })),
    [forecast, store.settings.alertTresoThreshold],
  );
  const months = getPnlBudgetMonths(store.settings);
  const focusMonth = months.filter((m) => m <= currentMonthKey()).at(-1) ?? currentMonthKey();
  const ytdMonths = ytdThroughMonth(months, focusMonth);
  const { lines, kpis } = buildPnLReportForStore(store, months);
  const bankHint = bankBalanceHint(store.bankRefreshedAt);
  const aging = useMemo(() => buildAgingAnalysis(store.clientInvoices), [store.clientInvoices]);
  const runway = useMemo(() => buildCashRunway(store), [store]);
  const dso = useMemo(() => buildDso(store), [store]);
  const collections = useMemo(() => buildCollectionCalendar(store), [store]);
  const budget = useMemo(() => buildBudgetConsumption(store), [store]);
  const tresoSpark = useMemo(() => forecast.map((r) => r.closing).slice(0, 6), [forecast]);
  const bfr = useMemo(() => buildBfrAnalysis(store), [store]);
  const anomalies = useMemo(() => buildAnomalies(store), [store]);
  const cashPass = useMemo(() => buildCashPassVerdict(store, 30), [store]);
  const fg = useMemo(() => buildFraisGenerauxKpi(store), [store]);
  const ms = useMemo(() => buildMasseSalarialeKpi(store), [store]);
  const bankTrend = useMemo(() => buildBankTrend(store), [store]);
  const categories = categorySituation(lines, ytdMonths, focusMonth);
  const resultatLine = lines.find((l) => l.id === "resultat_avant_is");
  const resultatYtdPlanned = resultatLine
    ? monthTotalThrough(resultatLine.planned, ytdMonths)
    : kpis.resultatPlanned;
  const resultatYtdRealised = resultatLine
    ? monthTotalThrough(resultatLine.realised, ytdMonths)
    : kpis.resultatRealised;
  const ecartBudget = resultatYtdRealised - resultatYtdPlanned;

  const resultatSeries = useMemo(() => {
    if (!resultatLine) return [];
    return buildResultatSeries(resultatLine.planned, resultatLine.realised, ytdMonths).map(
      (row) => ({
        ...row,
        month: labelMonth(row.monthKey),
      }),
    );
  }, [resultatLine, ytdMonths]);

  const chartConfig = {
    reelCumul: { label: "Réel cumulé", color: "hsl(217 78% 47%)" },
    budgetCumul: { label: "Budget cumulé", color: "hsl(215 16% 55%)" },
  };
  const tresoChartConfig = {
    closing: { label: "Solde prévu", color: "hsl(217 78% 47%)" },
    threshold: { label: "Seuil", color: "hsl(0 72% 51%)" },
  };

  return (
    <AppShell
      title="Situation"
      actions={
        <Button size="sm" variant="outline" onClick={() => openBankerPdf(store)}>
          Export PDF banquier
        </Button>
      }
    >
      <Tabs defaultValue="treso">
        <TabsList className="grid h-11 w-full grid-cols-2 sm:inline-flex sm:h-8 sm:w-auto">
          <TabsTrigger value="treso" className="text-xs">
            Trésorerie
          </TabsTrigger>
          <TabsTrigger value="pnl" className="text-xs">
            Résultat
          </TabsTrigger>
        </TabsList>

        <TabsContent value="treso" className="mt-3 space-y-3">
          {anomalies.length > 0 ? (
            <Panel title={`Anomalies détectées (${anomalies.length})`} bodyClassName="p-2">
              <ul className="space-y-1.5 text-[12px]">
                {anomalies.slice(0, 8).map((a) => (
                  <li
                    key={a.id}
                    className={cn(
                      "rounded-md px-2.5 py-1.5",
                      a.severity === "critical" && "bg-error-subtle text-error",
                      a.severity === "warning" && "bg-warning-subtle text-warning",
                      a.severity === "info" && "bg-muted/60",
                    )}
                  >
                    <span className="font-medium">{a.title}</span>
                    <span className="mt-0.5 block opacity-80">{a.detail}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <KpiStrip
            items={[
              {
                label: "Trésorerie",
                value: fmtEuro(k.tresorerie, 2),
                hint: bankHint.hint,
                tone: k.alert ? "bad" : bankHint.stale ? "warn" : "good",
                sparkline: bankTrend?.sparkline?.length ? bankTrend.sparkline : tresoSpark,
                trend: bankTrend
                  ? { value: bankTrend.delta, label: bankTrend.label, format: "euro" as const }
                  : undefined,
              },
              {
                label: "BFR",
                value: fmtEuro(bfr.bfr),
                tone: bfr.aboveThreshold ? "warn" : "default",
                hint:
                  bfr.deltaM1 != null
                    ? `Δ M-1 ${bfr.deltaM1 >= 0 ? "+" : ""}${fmtEuro(bfr.deltaM1)}`
                    : "créances − dettes",
              },
              {
                label: "Runway",
                value: runway.label,
                hint: runway.hint,
                tone: runway.tone,
              },
              {
                label: "DSO",
                value: dso.dsoDays != null ? `${dso.dsoDays} j` : "—",
                hint: "créances / CA 12 mois",
                tone: dsoTone(dso.dsoDays),
              },
              { label: "Encaissements", value: fmtEuro(k.encaissementsYtd) },
              { label: "Décaissements", value: fmtEuro(k.decaissementsYtd) },
              {
                label: "Flux net",
                value: fmtEuro(k.fluxNet),
                tone: k.fluxNet < 0 ? "bad" : "good",
              },
              {
                label: "Impayés retard",
                value: fmtEuro(k.impayes),
                tone: k.impayes > 0 ? "warn" : "default",
              },
              { label: "À venir", value: fmtEuro(k.aVenir) },
            ]}
          />

          <CashPassPanel verdict={cashPass} />

          {k.alert || k.impayes > 0 || aging.totalCount > 0 || !cashPass.passes ? (
            <Panel title="Alertes" bodyClassName="p-2">
              <ul className="space-y-1.5 text-[12px]">
                {!cashPass.passes && cashPass.tensionDate ? (
                  <li className="bg-[var(--daf-bad-soft)] px-2.5 py-1.5 text-[var(--daf-bad)]">
                    Tension trésorerie le {cashPass.tensionDate.slice(8, 10)}/
                    {cashPass.tensionDate.slice(5, 7)} — point bas {fmtEuro(cashPass.lowestPoint)}.
                  </li>
                ) : null}
                {k.alert ? (
                  <li className="bg-[var(--daf-bad-soft)] px-2.5 py-1.5 text-[var(--daf-bad)]">
                    Trésorerie sous {fmtEuro(store.settings.alertTresoThreshold)}.
                  </li>
                ) : null}
                {k.impayes > 0 ? (
                  <li className="bg-[var(--daf-bad-soft)]/70 px-2.5 py-1.5 text-[var(--daf-warn)]">
                    Impayés retard : {fmtEuro(k.impayes)}.{" "}
                    <Link to="/finance/postes/clients" className="underline">
                      Factures
                    </Link>
                  </li>
                ) : null}
              </ul>
              {aging.totalCount > 0 ? (
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {aging.buckets.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-md border border-border/60 px-2 py-1.5 text-center"
                    >
                      <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                        {b.label}
                      </p>
                      <p className="text-xs font-semibold tabular-nums">{fmtEuro(b.amountTtc)}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </Panel>
          ) : null}

          {collections.length > 0 ? (
            <Panel title="Encaissements attendus (60 j)" bodyClassName="p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {collections.slice(0, 4).map((w) => (
                  <div key={w.id} className="rounded-lg border border-border/60 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {w.label}
                    </p>
                    <p className="text-sm font-semibold tabular-nums">{fmtEuro(w.amountTtc)}</p>
                    <p className="text-[11px] text-muted-foreground">{w.count} factures</p>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}

          <Panel title="BFR" bodyClassName="p-3">
            <div className="mb-3 grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Créances
                </p>
                <p className="text-sm font-semibold tabular-nums">{fmtEuro(bfr.creances)}</p>
              </div>
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">Dettes</p>
                <p className="text-sm font-semibold tabular-nums">{fmtEuro(bfr.dettes)}</p>
              </div>
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">BFR net</p>
                <p className="text-sm font-semibold tabular-nums">{fmtEuro(bfr.bfr)}</p>
              </div>
            </div>
            {bfr.aboveThreshold ? (
              <p className="mb-2 text-xs text-warning">
                Au-dessus du seuil ({fmtEuro(store.settings.alertBfrThreshold)}).
              </p>
            ) : null}
            {bfr.history.length > 1 ? (
              <ChartContainer
                config={{ bfr: { label: "BFR", color: "hsl(217 78% 47%)" } }}
                className="h-[160px] w-full"
              >
                <LineChart
                  data={bfr.history.map((h) => ({
                    month: labelMonth(h.monthKey),
                    bfr: h.bfr,
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Line
                    type="monotone"
                    dataKey="bfr"
                    stroke="var(--color-bfr)"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ChartContainer>
            ) : null}
          </Panel>

          <Panel
            title="Prévision 6 mois"
            actions={
              <Link
                to="/finance/forecast"
                className="inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted"
              >
                Ouvrir les scénarios
              </Link>
            }
            bodyClassName="p-3"
          >
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Fin mois
                </p>
                <p className="text-sm font-semibold tabular-nums">
                  {fmtEuro(forecast[0]?.closing ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Point bas
                </p>
                <p className="text-sm font-semibold tabular-nums">{fmtEuro(lowest.closing)}</p>
                <p className="text-[11px] text-muted-foreground">{labelMonth(lowest.monthKey)}</p>
              </div>
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">Besoin</p>
                <p
                  className={cn(
                    "text-sm font-semibold tabular-nums",
                    fundingNeed > 0 && "text-error",
                  )}
                >
                  {fmtEuro(fundingNeed)}
                </p>
              </div>
              <div className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Mois sous seuil
                </p>
                <p className="text-sm font-semibold tabular-nums">{lowMonths.length}</p>
              </div>
            </div>
            {forecastSeries.length > 1 ? (
              <ChartContainer config={tresoChartConfig} className="h-[200px] w-full">
                <LineChart data={forecastSeries} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="closing"
                    name="Solde prévu"
                    stroke="var(--color-closing)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="threshold"
                    name="Seuil"
                    stroke="var(--color-threshold)"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ChartContainer>
            ) : null}
          </Panel>
        </TabsContent>

        <TabsContent value="pnl" className="mt-3 space-y-3">
          <KpiStrip
            items={[
              {
                label: "Produits YTD",
                value: fmtEuro(
                  monthTotalThrough(
                    lines.find((l) => l.id === "total_produits")?.realised ?? { total: 0 },
                    ytdMonths,
                  ),
                ),
              },
              {
                label: "Charges YTD",
                value: fmtEuro(
                  monthTotalThrough(
                    lines.find((l) => l.id === "total_charges_exploitation")?.realised ?? {
                      total: 0,
                    },
                    ytdMonths,
                  ),
                ),
              },
              {
                label: "Résultat YTD",
                value: fmtEuro(resultatYtdRealised),
                tone: resultatYtdRealised < 0 ? "bad" : "good",
              },
              {
                label: "Écart vs budget",
                value: fmtEuro(ecartBudget),
                tone: ecartBudget < 0 ? "bad" : "good",
                hint: `Budget ${fmtEuro(resultatYtdPlanned)}`,
              },
              {
                label: "Frais généraux",
                value: `${fg.tauxReel.toFixed(1).replace(".", ",")} %`,
                hint: `budget ${fg.tauxBudget.toFixed(1).replace(".", ",")} % · écart ${fmtEuro(fg.ecartMontant)}`,
                tone: Math.abs(fg.ecartPts) > 2 ? "warn" : "default",
              },
              {
                label: "Masse salariale ERP",
                value: fmtEuro(ms.reelErp),
                hint: `budget ${fmtEuro(ms.budget)} · Δ ${ms.ecartPct >= 0 ? "+" : ""}${ms.ecartPct.toFixed(1)} %`,
                tone: Math.abs(ms.ecartPct) > 5 ? "warn" : "default",
              },
              {
                label: "Conso. charges",
                value: `${budget.charges.tauxConsommation.toFixed(0)} %`,
                hint: `temps ${budget.tauxTemps.toFixed(0)} % · Δ ${budget.charges.ecartRythme >= 0 ? "+" : ""}${budget.charges.ecartRythme.toFixed(0)} pts`,
                tone: budget.charges.ecartRythme > 5 ? "warn" : "default",
              },
              {
                label: "Atterrissage résultat",
                value: fmtEuro(budget.resultat.atterrissageConservatif),
                hint: `tendanciel ${fmtEuro(budget.resultat.atterrissageTendanciel)}`,
                tone: budget.resultat.atterrissageConservatif < 0 ? "bad" : "good",
              },
              {
                label: `Réel ${labelMonth(focusMonth)}`,
                value: fmtEuro(resultatLine?.realised[focusMonth] ?? 0),
                tone: (resultatLine?.realised[focusMonth] ?? 0) < 0 ? "bad" : "good",
              },
            ]}
          />

          {resultatSeries.length > 1 ? (
            <Panel title="Résultat cumulé réel vs budget" bodyClassName="p-3">
              <ChartContainer config={chartConfig} className="h-[240px] w-full">
                <LineChart data={resultatSeries} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="reelCumul"
                    name="Réel cumulé"
                    stroke="var(--color-reelCumul)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="budgetCumul"
                    name="Budget cumulé"
                    stroke="var(--color-budgetCumul)"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ChartContainer>
            </Panel>
          ) : null}

          <Panel
            title={`Par catégorie · ${labelMonth(focusMonth)}`}
            actions={
              <Link
                to="/finance/analytique/budget"
                className="inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted"
              >
                Budget détaillé
              </Link>
            }
            bodyClassName="p-3 sm:p-4"
          >
            <ResponsiveRecords
              cards={
                <RecordCardList>
                  {categories.map((row) => {
                    const gapYtd = row.realisedYtd - row.plannedYtd;
                    const gapM = row.realisedMonth - row.plannedMonth;
                    const invert = row.id !== "total_produits" && row.id !== "resultat_avant_is";
                    return (
                      <RecordCard
                        key={row.id}
                        title={row.label}
                        amount={fmtEuro(row.realisedYtd)}
                        amountLabel="Réel YTD"
                        fields={[
                          { label: "Budget YTD", value: fmtEuro(row.plannedYtd) },
                          {
                            label: "Écart YTD",
                            value: fmtEuro(gapYtd),
                            emphasis: true,
                            tone: amountTone(invert ? -gapYtd : gapYtd),
                          },
                          { label: "Réel mois", value: fmtEuro(row.realisedMonth) },
                          { label: "Budget mois", value: fmtEuro(row.plannedMonth) },
                          {
                            label: "Écart mois",
                            value: fmtEuro(gapM),
                            emphasis: true,
                            tone: amountTone(invert ? -gapM : gapM),
                            full: true,
                          },
                        ]}
                      />
                    );
                  })}
                </RecordCardList>
              }
              table={
                <Table>
                  <TableHeader>
                    <TableRow className="text-[11px]">
                      <TableHead>Catégorie</TableHead>
                      <TableHead className="text-right">Réel YTD</TableHead>
                      <TableHead className="text-right">Budget YTD</TableHead>
                      <TableHead className="text-right">Écart YTD</TableHead>
                      <TableHead className="text-right">Réel mois</TableHead>
                      <TableHead className="text-right">Budget mois</TableHead>
                      <TableHead className="text-right">Écart mois</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categories.map((row) => {
                      const gapYtd = row.realisedYtd - row.plannedYtd;
                      const gapM = row.realisedMonth - row.plannedMonth;
                      const invert = row.id !== "total_produits" && row.id !== "resultat_avant_is";
                      return (
                        <TableRow key={row.id} className="text-[12px]">
                          <TableCell className="font-medium">{row.label}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.realisedYtd)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.plannedYtd)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right tabular-nums",
                              amountTone(invert ? -gapYtd : gapYtd),
                            )}
                          >
                            {fmtEuro(gapYtd)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.realisedMonth)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.plannedMonth)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right tabular-nums",
                              amountTone(invert ? -gapM : gapM),
                            )}
                          >
                            {fmtEuro(gapM)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              }
            />
          </Panel>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
