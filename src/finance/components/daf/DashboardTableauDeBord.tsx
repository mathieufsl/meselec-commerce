import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  ComposedChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import { KpiStrip, Panel, amountTone } from "@/finance/components/daf/AppShell";
import {
  AlertsPanel,
  HealthScoreCard,
  MiniSparkline,
  MorningBriefPanel,
} from "@/finance/components/daf/MorningBrief";
import { CashPassPanel, DetectedPatternsPanel } from "@/finance/components/daf/CashPassPanel";
import { RecordCard, RecordCardList, ResponsiveRecords } from "@/finance/components/daf/Mobile";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { TableauDeBord } from "@/finance/lib/dashboardTableauDeBord";
import type { DafAlert, HealthScore, MorningBriefItem } from "@/finance/lib/morningBrief";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";
import { buildBudgetConsumption } from "@/finance/lib/budgetConsumption";
import { buildBfrAnalysis } from "@/finance/lib/bfrCalculation";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { getDafStoreForCode, setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { openBankerPdf } from "@/finance/lib/pdfExport";
import {
  buildSocieteContributions,
  formatContributionHint,
} from "@/finance/lib/societeContribution";
import { DAF_SOCIETE_BY_ID } from "@/finance/lib/societes";
import { buildCashRunway } from "@/finance/lib/tresoForecast";
import { buildCashPassVerdict } from "@/finance/lib/upcomingPayments";
import { applyPatternStatuses, detectSpendPatterns } from "@/finance/lib/patternDetection";
import {
  buildBankTrend,
  buildCashFlowTrend,
  buildFraisGenerauxKpi,
  buildMasseSalarialeKpi,
} from "@/finance/lib/pilotageRatios";
import { fmtEuro, fmtEuroAccounting, fmtPctWhole } from "@/finance/lib/format";
import { cn } from "@/lib/utils";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";

const CHART_COLORS = ["#1B6FD6", "#00C4D6", "#04A957", "#F5A623", "#E5484D", "#38B6FF", "#6B7783"];

function focusMonthTitle(monthKey: string): string {
  const [y = 1970, m = 1] = monthKey.split("-").map(Number);
  const name = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "long" });
  return `${name.charAt(0).toUpperCase() + name.slice(1)} : réel vs prévision`;
}

export function DashboardTableauDeBord({
  data,
  brief,
  healthScores,
  alerts,
  sparkSeries,
}: {
  data: TableauDeBord;
  brief?: MorningBriefItem[];
  healthScores?: Array<{ title: string; score: HealthScore }>;
  alerts?: DafAlert[];
  sparkSeries?: number[];
}) {
  const store = useDafStore();
  const { isConsolidated, selectedSocieteIds, selectSingle } = useCompanySelection();
  const bankHint = bankBalanceHint(store.bankRefreshedAt);
  const runway = useMemo(() => buildCashRunway(store), [store]);
  const budget = useMemo(() => buildBudgetConsumption(store), [store]);
  const bfr = useMemo(() => buildBfrAnalysis(store), [store]);
  const cashPass = useMemo(() => buildCashPassVerdict(store, 30), [store]);
  const bankTrend = useMemo(() => buildBankTrend(store), [store]);
  const cashTrend = useMemo(() => buildCashFlowTrend(store), [store]);
  const fg = useMemo(() => buildFraisGenerauxKpi(store), [store]);
  const ms = useMemo(() => buildMasseSalarialeKpi(store), [store]);
  const patterns = useMemo(
    () =>
      applyPatternStatuses(
        detectSpendPatterns(
          store.bankTransactions ?? [],
          store.confirmedPatternIds,
          store.ignoredPatternIds,
        ),
        store,
      ),
    [store],
  );
  const barChartWithAvg = useMemo(() => {
    const rows = data.barChartData;
    return rows.map((row, i) => {
      const slice = rows.slice(Math.max(0, i - 2), i + 1);
      const encAvg = slice.reduce((s, r) => s + r.encaissements, 0) / slice.length;
      const decAvg = slice.reduce((s, r) => s + r.decaissements, 0) / slice.length;
      return {
        ...row,
        encaisseAvg3: encAvg,
        decaisseAvg3: decAvg,
        fluxNet: row.encaissements - row.decaissements,
      };
    });
  }, [data.barChartData]);
  const interco = store.intercoEliminationSummary;
  const contributions = useMemo(() => {
    if (!isConsolidated) return [];
    return buildSocieteContributions(
      selectedSocieteIds.map((id) => ({
        societeId: id,
        store: getDafStoreForCode(DAF_SOCIETE_BY_ID[id]?.code ?? "MESELEC"),
      })),
    );
  }, [isConsolidated, selectedSocieteIds, store]);
  const { kpis, focusMonth } = data;
  const period = data.periodLabel;
  const sparkDelta =
    sparkSeries && sparkSeries.length >= 2
      ? sparkSeries[sparkSeries.length - 1]! - sparkSeries[sparkSeries.length - 2]!
      : null;

  const barConfig = {
    encaissements: { label: "Encaissements", color: "hsl(142 71% 45%)" },
    decaissements: { label: "Décaissements", color: "hsl(var(--destructive))" },
    encaisseAvg3: { label: "Moy. enc. 3m", color: "hsl(142 40% 30%)" },
    decaisseAvg3: { label: "Moy. déc. 3m", color: "hsl(0 50% 35%)" },
    fluxNet: { label: "Flux net", color: "hsl(217 78% 47%)" },
  };

  const pieConfig = Object.fromEntries(
    data.sorties.map((s, i) => [
      s.id,
      { label: s.label, color: CHART_COLORS[i % CHART_COLORS.length] ?? "#6B7783" },
    ]),
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => openBankerPdf(store)}>
          Export PDF banquier
        </Button>
      </div>
      {interco && (interco.eliminatedCa > 0 || interco.eliminatedCharges > 0) ? (
        <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Consolidation : dont {fmtEuro(interco.eliminatedCa + interco.eliminatedCharges)} éliminés
          inter-co ({interco.clientCount} fact. clients · {interco.supplierCount} fact. fourn.).
        </p>
      ) : null}
      {brief?.length ? (
        <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <MorningBriefPanel items={brief} />
          <div className="space-y-4">
            {healthScores?.length ? (
              <div className="grid grid-cols-3 gap-2">
                {healthScores.map((h) => (
                  <HealthScoreCard key={h.title} title={h.title} score={h.score} />
                ))}
              </div>
            ) : null}
            {alerts?.length ? <AlertsPanel alerts={alerts} /> : null}
          </div>
        </div>
      ) : null}

      <KpiStrip
        items={[
          {
            label: `Chiffre d'affaires · ${period}`,
            value: fmtEuro(kpis.ca6m),
            sparkline: data.tresoEvolution.map((r) => r.encaissements).slice(-6),
            hint: contributions.length
              ? formatContributionHint(contributions, "caShare")
              : undefined,
          },
          {
            label: `Charges d'exploitation · ${period}`,
            value: fmtEuro(kpis.charges6m),
            tone: "bad" as const,
            sparkline: data.tresoEvolution.map((r) => r.decaissements).slice(-6),
            hint: contributions.length
              ? formatContributionHint(contributions, "chargesShare")
              : `Conso ${budget.charges.tauxConsommation.toFixed(0)} % · temps ${budget.tauxTemps.toFixed(0)} %`,
          },
          {
            label: `Masse salariale · ${period}`,
            value: fmtEuro(kpis.masseSalariale6m),
            hint: `ERP ${fmtEuro(ms.reelErp)} · budget ${fmtEuro(ms.budget)} · Δ ${ms.ecartPct.toFixed(0)} %`,
            tone: (Math.abs(ms.ecartPct) > 5 ? "warn" : "bad") as "warn" | "bad",
          },
          {
            label: "Trésorerie",
            value: fmtEuro(kpis.tresorerie),
            hint: contributions.length
              ? `${bankHint.hint} · ${formatContributionHint(contributions, "tresoShare")}`
              : bankHint.hint,
            tone: (kpis.tresorerie < 5000 || bankHint.stale ? "warn" : "default") as
              "warn" | "default",
            sparkline: bankTrend?.sparkline?.length
              ? bankTrend.sparkline
              : data.tresoEvolution.map((r) => r.tresorerie).slice(-6),
            trend: bankTrend
              ? { value: bankTrend.delta, label: bankTrend.label, format: "euro" as const }
              : sparkDelta != null
                ? {
                    value: sparkDelta,
                    label: `vs mois préc. ${sparkDelta >= 0 ? "+" : ""}${fmtEuro(sparkDelta)}`,
                    format: "euro" as const,
                  }
                : undefined,
          },
          {
            label: "Frais généraux",
            value: `${fg.tauxReel.toFixed(1).replace(".", ",")} %`,
            hint: `budget ${fg.tauxBudget.toFixed(1).replace(".", ",")} % · ${fmtEuro(fg.reel)} / ${fmtEuro(fg.budget)}`,
            tone: Math.abs(fg.ecartPts) > 2 ? "warn" : "default",
          },
          {
            label: "Runway",
            value: runway.label,
            hint: runway.hint,
            tone: runway.tone,
          },
          {
            label: `Flux net tréso · ${period}`,
            value: fmtEuroAccounting(kpis.fluxNet6m),
            tone: (kpis.fluxNet6m < 0 ? "bad" : "good") as "bad" | "good",
            hint: cashTrend?.label,
          },
          {
            label: "Atterrissage résultat",
            value: fmtEuro(budget.resultat.atterrissageConservatif),
            hint: `budget annuel ${fmtEuro(budget.resultat.budgetAnnuel)}`,
            tone: budget.resultat.atterrissageConservatif < 0 ? "bad" : "good",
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
        ]}
      />
      <CashPassPanel verdict={cashPass} />
      {cashTrend ? (
        <p className="text-xs text-muted-foreground">
          Encaissements moy. 3 mois : {fmtEuro(cashTrend.encaisseAvg3)}
          {cashTrend.encaisseDeltaPct != null
            ? ` (${cashTrend.encaisseDeltaPct >= 0 ? "↑ +" : "↓ "}${Math.abs(cashTrend.encaisseDeltaPct).toFixed(1)} %)`
            : ""}
          {" · "}
          Décaissements moy. 3 mois : {fmtEuro(cashTrend.decaisseAvg3)} · {cashTrend.label}
        </p>
      ) : null}
      <DetectedPatternsPanel
        patterns={patterns}
        onConfirm={(id) =>
          setDafStore((s) => ({
            ...s,
            confirmedPatternIds: [...new Set([...(s.confirmedPatternIds ?? []), id])],
            ignoredPatternIds: (s.ignoredPatternIds ?? []).filter((x) => x !== id),
          }))
        }
        onIgnore={(id) =>
          setDafStore((s) => ({
            ...s,
            ignoredPatternIds: [...new Set([...(s.ignoredPatternIds ?? []), id])],
            confirmedPatternIds: (s.confirmedPatternIds ?? []).filter((x) => x !== id),
          }))
        }
      />
      {contributions.length > 1 ? (
        <Panel title="Contribution par société" bodyClassName="p-3">
          <div className="mb-3 flex flex-wrap gap-2">
            {contributions.map((c) => (
              <button
                key={c.societeId}
                type="button"
                onClick={() => selectSingle(c.societeId)}
                className="rounded-lg border border-border/60 px-3 py-2 text-left text-xs hover:bg-muted/50"
              >
                <span className="font-semibold">{c.code}</span>
                <span className="mt-0.5 block text-muted-foreground">
                  CA {Math.round(c.caShare * 100)} % · Tréso {fmtEuro(c.tresorerie)}
                </span>
              </button>
            ))}
          </div>
          <ChartContainer
            config={Object.fromEntries(
              contributions.map((c, i) => [
                c.code,
                { label: c.code, color: CHART_COLORS[i % CHART_COLORS.length]! },
              ]),
            )}
            className="h-[180px] w-full"
          >
            <BarChart
              data={[
                {
                  metric: "CA",
                  ...Object.fromEntries(contributions.map((c) => [c.code, c.ca])),
                },
                {
                  metric: "Charges",
                  ...Object.fromEntries(contributions.map((c) => [c.code, c.charges])),
                },
                {
                  metric: "Trésorerie",
                  ...Object.fromEntries(contributions.map((c) => [c.code, c.tresorerie])),
                },
              ]}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="metric" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis
                tickLine={false}
                axisLine={false}
                fontSize={11}
                tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Legend />
              {contributions.map((c, i) => (
                <Bar
                  key={c.code}
                  dataKey={c.code}
                  stackId="a"
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                />
              ))}
            </BarChart>
          </ChartContainer>
        </Panel>
      ) : null}
      {sparkSeries?.length ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Tendance trésorerie (6 mois)</span>
          <MiniSparkline values={sparkSeries} />
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4">
          <Panel title="Évolution mensuelle de la trésorerie" bodyClassName="p-3 sm:p-0">
            <ResponsiveRecords
              cards={
                <RecordCardList>
                  {data.tresoEvolution.map((row) => (
                    <RecordCard
                      key={row.monthKey}
                      title={row.monthLabel}
                      amount={fmtEuroAccounting(row.tresorerie)}
                      amountTone={amountTone(row.tresorerie)}
                      amountLabel="Trésorerie"
                      fields={[
                        { label: "Encaissements", value: fmtEuro(row.encaissements) },
                        {
                          label: "Décaissements",
                          value: fmtEuro(row.decaissements),
                          tone: "text-error",
                        },
                        {
                          label: "Flux net",
                          value: fmtEuroAccounting(row.fluxNet),
                          tone: amountTone(row.fluxNet),
                          emphasis: true,
                        },
                      ]}
                    />
                  ))}
                </RecordCardList>
              }
              table={
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Mois</TableHead>
                        <TableHead className="text-right">Encaissements</TableHead>
                        <TableHead className="text-right">Décaissements</TableHead>
                        <TableHead className="text-right">Flux net</TableHead>
                        <TableHead className="text-right">Trésorerie</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.tresoEvolution.map((row) => (
                        <TableRow key={row.monthKey}>
                          <TableCell className="font-medium">{row.monthLabel}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.encaissements)}
                          </TableCell>
                          <TableCell className={cn("text-right tabular-nums", amountTone(-1))}>
                            {fmtEuro(row.decaissements)}
                          </TableCell>
                          <TableCell
                            className={cn("text-right tabular-nums", amountTone(row.fluxNet))}
                          >
                            {fmtEuroAccounting(row.fluxNet)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-semibold tabular-nums",
                              amountTone(row.tresorerie),
                            )}
                          >
                            {fmtEuroAccounting(row.tresorerie)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              }
            />
          </Panel>

          <Panel title={focusMonthTitle(focusMonth)} bodyClassName="p-3 sm:p-0">
            <ResponsiveRecords
              cards={
                <RecordCardList>
                  {data.reelVsBudget.map((row) => (
                    <RecordCard
                      key={row.indicateur}
                      title={row.indicateur}
                      amount={fmtEuro(row.reel)}
                      amountLabel="Réel"
                      fields={[
                        {
                          label: "Budget / mois",
                          value: row.budget != null ? fmtEuro(row.budget) : "",
                        },
                        {
                          label: "Écart",
                          value: row.ecart != null ? fmtEuroAccounting(row.ecart) : "",
                          emphasis: true,
                          tone:
                            row.ecart != null
                              ? row.indicateur === "Décaissements"
                                ? amountTone(-row.ecart)
                                : amountTone(row.ecart)
                              : "text-muted-foreground",
                        },
                      ]}
                    />
                  ))}
                </RecordCardList>
              }
              table={
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Indicateur</TableHead>
                        <TableHead className="text-right">Réel</TableHead>
                        <TableHead className="text-right">Budget / mois</TableHead>
                        <TableHead className="text-right">Écart</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.reelVsBudget.map((row) => (
                        <TableRow key={row.indicateur}>
                          <TableCell>{row.indicateur}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.reel)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {row.budget != null ? fmtEuro(row.budget) : ""}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right tabular-nums",
                              row.ecart != null
                                ? row.indicateur === "Décaissements"
                                  ? amountTone(-row.ecart)
                                  : amountTone(row.ecart)
                                : "text-muted-foreground",
                            )}
                          >
                            {row.ecart != null ? fmtEuroAccounting(row.ecart) : ""}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              }
            />
          </Panel>

          <Panel title="Encaissements vs décaissements (mensuel)" bodyClassName="pt-2">
            <ChartContainer
              config={barConfig}
              className="aspect-[4/3] h-[220px] w-full sm:aspect-[16/9] sm:h-[260px]"
            >
              <ComposedChart
                data={barChartWithAvg}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  className="stroke-border/50"
                />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Legend />
                <Bar
                  dataKey="encaissements"
                  fill="var(--color-encaissements)"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="decaissements"
                  fill="var(--color-decaissements)"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="encaisseAvg3"
                  stroke="var(--color-encaisseAvg3)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="decaisseAvg3"
                  stroke="var(--color-decaisseAvg3)"
                  strokeWidth={2}
                  dot={false}
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="fluxNet"
                  stroke="var(--color-fluxNet)"
                  strokeWidth={1.5}
                  dot={{ r: 2 }}
                />
              </ComposedChart>
            </ChartContainer>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title={`Où va mon argent ? (${period})`} bodyClassName="p-3 sm:p-0">
            <ResponsiveRecords
              cards={
                <RecordCardList>
                  {data.sorties.map((row) => (
                    <RecordCard
                      key={row.id}
                      title={row.label}
                      subtitle={`${fmtPctWhole(row.pct)} des sorties`}
                      amount={fmtEuro(row.amount)}
                    />
                  ))}
                  <RecordCard
                    key="total"
                    title="Total sorties"
                    className="bg-muted/50"
                    amount={fmtEuro(data.totalSorties)}
                  />
                </RecordCardList>
              }
              table={
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Poste</TableHead>
                        <TableHead className="text-right">Montant</TableHead>
                        <TableHead className="text-right">% sorties</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.sorties.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell>{row.label}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtEuro(row.amount)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtPctWhole(row.pct)}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/50 font-semibold hover:bg-muted/50">
                        <TableCell>Total sorties</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(data.totalSorties)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">100 %</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              }
            />
          </Panel>

          <Panel title={`Répartition des sorties (${period})`}>
            <div className="flex flex-col items-center gap-4 lg:flex-row">
              <ChartContainer config={pieConfig} className="mx-auto h-[220px] w-full max-w-[260px]">
                <PieChart>
                  <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                  <Pie
                    data={data.sorties}
                    dataKey="amount"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {data.sorties.map((entry, index) => (
                      <Cell key={entry.id} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ChartContainer>
              <ul className="min-w-0 flex-1 space-y-1.5 text-xs text-muted-foreground">
                {data.sorties.map((row, i) => (
                  <li key={row.id} className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                    />
                    <span className="min-w-0 flex-1 truncate text-foreground">{row.label}</span>
                    <span className="shrink-0 tabular-nums font-medium text-foreground">
                      {fmtPctWhole(row.pct)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
