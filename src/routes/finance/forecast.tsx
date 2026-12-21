import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { CartesianGrid, Legend, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  AppShell,
  KpiStrip,
  Panel,
  StickyTable,
  amountTone,
} from "@/finance/components/daf/AppShell";
import { ColumnPicker, RecordCardList, ResponsiveRecords } from "@/finance/components/daf/Mobile";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { removeWithUndo } from "@/finance/lib/dafDestructiveActions";
import { exportTresoForecastCsv } from "@/finance/lib/dafExport";
import { setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { currentMonthKey, fmtEuro, fmtPct, labelMonth, uid } from "@/finance/lib/format";
import { clientsInvoiceSearch } from "@/finance/lib/invoiceStatus";
import {
  buildTresoForecastScenario,
  buildWeeklyOutlook,
  getTresoScenario,
  resolveTresoOpeningBalance,
  summarizeTresoForecast,
  TRESO_SCENARIOS,
  tresoOpeningSourceLabel,
  type TresoScenarioCode,
} from "@/finance/lib/tresoForecast";
import type { ForecastOpexLine } from "@/finance/lib/dafTypes";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/finance/forecast")({
  component: ForecastPage,
});

function ForecastPage() {
  const store = useDafStore();
  const [scenarioCode, setScenarioCode] = useState<TresoScenarioCode>("base");
  const rows = buildTresoForecastScenario(store, scenarioCode);
  const baseRows = buildTresoForecastScenario(store, "base");
  const prudentRows = buildTresoForecastScenario(store, "prudent");
  const stressRows = buildTresoForecastScenario(store, "stress");
  const weekly = buildWeeklyOutlook(store, 4);
  const scenario = getTresoScenario(scenarioCode);
  const month = currentMonthKey();
  const [opexMonth, setOpexMonth] = useState(month);
  const opex = store.forecastOpex.filter((l) => l.monthKey === opexMonth);
  const threshold = store.settings.alertTresoThreshold;
  const { lowMonths, lowest: lowestRow, fundingNeed } = summarizeTresoForecast(rows, threshold);
  const horizonDelta = (rows.at(-1)?.closing ?? 0) - (baseRows.at(-1)?.closing ?? 0);
  const [mobileMonth, setMobileMonth] = useState<string>(rows[0]?.monthKey ?? month);
  const mobileRow = rows.find((r) => r.monthKey === mobileMonth) ?? rows[0];
  const scenarioChart = useMemo(
    () =>
      baseRows.map((row, i) => ({
        month: labelMonth(row.monthKey),
        base: row.closing,
        prudent: prudentRows[i]?.closing ?? 0,
        stress: stressRows[i]?.closing ?? 0,
      })),
    [baseRows, prudentRows, stressRows],
  );
  const scenarioChartConfig = {
    base: { label: "Base", color: "hsl(217 78% 47%)" },
    prudent: { label: "Prudent", color: "hsl(38 92% 50%)" },
    stress: { label: "Stress", color: "hsl(0 72% 51%)" },
  };

  function addOpex() {
    const line: ForecastOpexLine = {
      id: uid(),
      monthKey: opexMonth,
      accountNumber: "601000000",
      accountLabel: "Nouveau poste",
      amount: 0,
    };
    setDafStore((s) => ({ ...s, forecastOpex: [...s.forecastOpex, line] }));
  }

  function updateOpex(id: string, patch: Partial<ForecastOpexLine>) {
    setDafStore((s) => ({
      ...s,
      forecastOpex: s.forecastOpex.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
  }

  function removeOpex(id: string) {
    removeWithUndo(
      "Poste forecast",
      (s) => s.forecastOpex,
      (s, next) => ({ ...s, forecastOpex: next }),
      (l) => l.id === id,
    );
  }

  function freezeScenario() {
    setDafStore((s) => ({
      ...s,
      tresoFrozenRef: rows.map((row) => ({
        monthKey: row.monthKey,
        amount: row.closing,
      })),
    }));
    toast.success(`Scénario ${scenario.label} figé pour comparaison.`);
  }

  const natures: Array<{
    label: string;
    getter: (r: (typeof rows)[0]) => number;
    bold?: boolean;
    drill?: "encaissements";
  }> = [
    { label: "Solde début", getter: (r) => r.opening },
    { label: "Encaissements", getter: (r) => r.encaissements, drill: "encaissements" },
    { label: "Décaiss. exploit.", getter: (r) => -r.opex },
    { label: "Prélèvements", getter: (r) => -r.prelevements },
    { label: "Social", getter: (r) => -r.social },
    { label: "CCA net", getter: (r) => r.ccaNet },
    { label: "TVA nette", getter: (r) => -Math.max(0, r.tva) },
    { label: "Solde fin", getter: (r) => r.closing, bold: true },
    { label: "Après cost-killing", getter: (r) => r.afterCostKilling, bold: true },
  ];

  return (
    <AppShell
      title="Prévisions"
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => exportTresoForecastCsv(rows, scenario.label)}
        >
          Export CSV
        </Button>
      }
    >
      {" "}
      <div className="space-y-3">
        <Panel
          title="Scénario de trésorerie"
          actions={
            <Button variant="outline" size="sm" onClick={freezeScenario}>
              Figer ce scénario
            </Button>
          }
        >
          <div className="grid gap-2 md:grid-cols-3">
            {TRESO_SCENARIOS.map((item) => {
              const active = item.code === scenarioCode;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setScenarioCode(item.code)}
                  className={cn(
                    "rounded-xl border px-3 py-3 text-left transition-colors",
                    active
                      ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                      : "border-border/70 hover:bg-muted/40",
                  )}
                >
                  <span className="text-sm font-semibold">{item.label}</span>
                  <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">
                    Encaissements {fmtPct(item.collectionRate)}
                    {item.collectionDelayMonths
                      ? ` · décalés de ${item.collectionDelayMonths} mois`
                      : " · aux échéances"}
                    {item.expenseMultiplier !== 1
                      ? ` · dépenses +${Math.round((item.expenseMultiplier - 1) * 100)} %`
                      : ""}
                  </span>
                </button>
              );
            })}
          </div>
          {scenarioCode !== "base" ? (
            <p
              className={cn(
                "mt-3 rounded-lg px-3 py-2 text-xs",
                horizonDelta < 0 ? "bg-error-subtle text-error" : "bg-success-subtle text-success",
              )}
            >
              Impact à 7 mois vs base : {fmtEuro(horizonDelta)}. Point bas en{" "}
              {labelMonth(lowestRow.monthKey)} : {fmtEuro(lowestRow.closing)}.
            </p>
          ) : null}
        </Panel>

        <Panel title="Comparaison des scénarios" bodyClassName="p-3">
          <ChartContainer config={scenarioChartConfig} className="h-[220px] w-full">
            <LineChart data={scenarioChart} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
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
                dataKey="base"
                stroke="var(--color-base)"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="prudent"
                stroke="var(--color-prudent)"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="stress"
                stroke="var(--color-stress)"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ChartContainer>
        </Panel>

        <Panel title="Sorties à 4 semaines" bodyClassName="p-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {weekly.map((w) => (
              <div key={w.id} className="rounded-lg border border-border/60 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  {w.label}
                </p>
                <p className="text-sm font-semibold tabular-nums">{fmtEuro(w.total)}</p>
                <p className="text-[11px] text-muted-foreground">{w.items.length} postes</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Solde d’ouverture">
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{tresoOpeningSourceLabel(store)}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={store.tresoOpeningUsePennylane !== false ? "default" : "outline"}
                onClick={() =>
                  setDafStore((s) => ({
                    ...s,
                    tresoOpeningUsePennylane: true,
                    tresoOpeningBalance: s.bankBalance,
                  }))
                }
              >
                Utiliser solde Pennylane
              </Button>
              <Button
                type="button"
                size="sm"
                variant={store.tresoOpeningUsePennylane === false ? "default" : "outline"}
                onClick={() => setDafStore((s) => ({ ...s, tresoOpeningUsePennylane: false }))}
              >
                Saisir manuellement
              </Button>
            </div>
            {store.tresoOpeningUsePennylane === false ? (
              <label className="block max-w-sm space-y-1 text-sm">
                <span className="font-medium">Montant</span>
                <Input
                  type="number"
                  value={store.tresoOpeningBalance}
                  onChange={(e) =>
                    setDafStore((s) => ({
                      ...s,
                      tresoOpeningBalance: Number(e.target.value) || 0,
                    }))
                  }
                />
              </label>
            ) : (
              <p className="text-sm font-semibold tabular-nums">
                {fmtEuro(resolveTresoOpeningBalance(store))}
              </p>
            )}
          </div>
        </Panel>

        <KpiStrip
          items={[
            {
              label: `Solde fin · ${scenario.label}`,
              value: fmtEuro(rows[0]?.closing ?? 0),
              tone: (rows[0]?.closing ?? 0) < threshold ? "bad" : "default",
            },
            {
              label: "Besoin de financement",
              value: fmtEuro(fundingNeed),
              hint: fundingNeed
                ? `Avant ${labelMonth(lowestRow.monthKey)}`
                : "Aucun besoin sur l’horizon",
              tone: fundingNeed ? "bad" : "good",
            },
            {
              label: "Plus bas horizon",
              value: fmtEuro(lowestRow.closing),
              hint: labelMonth(lowestRow.monthKey),
              tone: lowestRow.closing < threshold ? "bad" : "default",
            },
            {
              label: "Seuil alerte",
              value: fmtEuro(threshold),
              hint: lowMonths.length
                ? `${lowMonths.length} mois sous seuil`
                : "Aucun mois sous seuil",
              tone: lowMonths.length ? "bad" : "good",
            },
          ]}
        />

        {lowMonths.length > 0 ? (
          <div className="border border-[var(--daf-bad)]/30 bg-[var(--daf-bad-soft)] px-3 py-2 text-[12px] text-[var(--daf-bad)]">
            Besoin minimum de {fmtEuro(fundingNeed)} avant {labelMonth(lowestRow.monthKey)} pour
            rester au-dessus du seuil de {fmtEuro(threshold)}. Mois concernés :{" "}
            {lowMonths.map((r) => labelMonth(r.monthKey)).join(", ")}.
            <div className="mt-2 flex h-2 overflow-hidden border border-[var(--daf-border)] bg-[var(--daf-panel)]">
              {rows.map((r) => {
                const ratio = Math.max(0, Math.min(1, r.closing / Math.max(threshold * 2, 1)));
                return (
                  <div
                    key={r.monthKey}
                    className={cn(
                      "h-full flex-1 border-r border-white/50 last:border-0",
                      r.closing < threshold ? "bg-[var(--daf-bad)]" : "bg-[var(--daf-good)]",
                    )}
                    style={{ opacity: 0.45 + ratio * 0.55 }}
                    title={`${labelMonth(r.monthKey)}: ${fmtEuro(r.closing)}`}
                  />
                );
              })}
            </div>
          </div>
        ) : null}

        <Panel title="Grille trésorerie" bodyClassName="p-3 sm:p-0">
          <ResponsiveRecords
            cards={
              <div className="space-y-3">
                <ColumnPicker
                  label="Mois"
                  options={rows.map((r) => ({ key: r.monthKey, label: labelMonth(r.monthKey) }))}
                  value={mobileMonth}
                  onChange={setMobileMonth}
                />
                {mobileRow ? (
                  <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card">
                    {natures.map((nat) => {
                      const v = nat.getter(mobileRow);
                      return (
                        <div
                          key={nat.label}
                          className={cn(
                            "flex items-center justify-between gap-3 px-3 py-2.5 text-sm",
                            nat.bold && "bg-muted/40 font-semibold",
                          )}
                        >
                          <span className="min-w-0 truncate">{nat.label}</span>
                          {nat.drill === "encaissements" && v !== 0 ? (
                            <Link
                              to="/finance/postes/clients"
                              search={clientsInvoiceSearch({ dueMonth: mobileRow.monthKey })}
                              className={cn(
                                "shrink-0 tabular-nums text-primary hover:underline",
                                amountTone(v),
                              )}
                            >
                              {fmtEuro(v)}
                            </Link>
                          ) : (
                            <span className={cn("shrink-0 tabular-nums", amountTone(v))}>
                              {fmtEuro(v)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            }
            table={
              <StickyTable maxHeight="none" className="rounded-none border-0">
                <table className="w-full min-w-[720px] border-collapse text-[13px]">
                  <thead className="sticky top-0 z-10 bg-[var(--daf-row)]">
                    <tr>
                      <th className="sticky left-0 z-[11] border-b border-r border-[var(--daf-border)] bg-[var(--daf-row)] px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--daf-muted)]">
                        Nature
                      </th>
                      {rows.map((r) => (
                        <th
                          key={r.monthKey}
                          className={cn(
                            "border-b border-[var(--daf-border)] px-2 py-2 text-right text-[11px] font-semibold text-[var(--daf-muted)]",
                            r.closing < threshold &&
                              "bg-[var(--daf-bad-soft)] text-[var(--daf-bad)]",
                          )}
                        >
                          {labelMonth(r.monthKey)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {natures.map((nat) => (
                      <tr
                        key={nat.label}
                        className={cn(
                          "border-b border-[var(--daf-border)]",
                          nat.bold && "bg-[var(--daf-row)] font-semibold",
                        )}
                      >
                        <td className="sticky left-0 z-[10] border-r border-[var(--daf-border)] bg-[var(--daf-panel)] px-3 py-2">
                          {nat.label}
                        </td>
                        {rows.map((r) => {
                          const v = nat.getter(r);
                          const alertCol = nat.bold && r.closing < threshold;
                          const content = fmtEuro(v);
                          return (
                            <td
                              key={r.monthKey}
                              className={cn(
                                "px-2 py-2 text-right font-[family-name:var(--daf-mono)] tabular-nums",
                                amountTone(v),
                                alertCol &&
                                  "bg-[var(--daf-bad-soft)] font-semibold text-[var(--daf-bad)]",
                              )}
                            >
                              {nat.drill === "encaissements" && v !== 0 ? (
                                <Link
                                  to="/finance/postes/clients"
                                  search={clientsInvoiceSearch({ dueMonth: r.monthKey })}
                                  className="text-primary hover:underline"
                                >
                                  {content}
                                </Link>
                              ) : (
                                content
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </StickyTable>
            }
          />
        </Panel>

        <Panel
          title={`Décaissements forecast — ${labelMonth(opexMonth)}`}
          actions={
            <div className="flex items-center gap-2">
              <select
                aria-label="Mois des décaissements"
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={opexMonth}
                onChange={(event) => setOpexMonth(event.target.value)}
              >
                {rows.map((row) => (
                  <option key={row.monthKey} value={row.monthKey}>
                    {labelMonth(row.monthKey)}
                  </option>
                ))}
              </select>
              <Button size="sm" className="h-8 text-xs" onClick={addOpex}>
                Ajouter ligne
              </Button>
            </div>
          }
        >
          <ResponsiveRecords
            cards={
              <RecordCardList empty="Aucune ligne de décaissement">
                {opex.map((l) => (
                  <div
                    key={l.id}
                    className="space-y-2 rounded-xl border border-border/70 bg-card p-3"
                  >
                    <Input
                      className="h-10"
                      value={l.accountLabel}
                      placeholder="Libellé"
                      onChange={(e) => updateOpex(l.id, { accountLabel: e.target.value })}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        className="h-10 font-mono text-xs"
                        value={l.accountNumber}
                        placeholder="Compte"
                        onChange={(e) => updateOpex(l.id, { accountNumber: e.target.value })}
                      />
                      <Input
                        className="h-10 text-right"
                        type="number"
                        inputMode="decimal"
                        value={l.amount}
                        onChange={(e) => updateOpex(l.id, { amount: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button variant="outline" size="sm" onClick={() => removeOpex(l.id)}>
                        Supprimer
                      </Button>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2.5 text-sm font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">
                    {fmtEuro(opex.reduce((s, l) => s + l.amount, 0))}
                  </span>
                </div>
              </RecordCardList>
            }
            table={
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-border text-[11px] text-muted-foreground">
                    <th className="px-1 py-1 text-left font-medium">Compte</th>
                    <th className="px-1 py-1 text-left font-medium">Libellé</th>
                    <th className="px-1 py-1 text-right font-medium">Montant</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {opex.map((l) => (
                    <tr key={l.id} className="border-b border-border/60">
                      <td className="p-1">
                        <Input
                          className="h-7 font-mono text-xs"
                          value={l.accountNumber}
                          onChange={(e) => updateOpex(l.id, { accountNumber: e.target.value })}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-7 text-xs"
                          value={l.accountLabel}
                          onChange={(e) => updateOpex(l.id, { accountLabel: e.target.value })}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-7 text-right text-xs"
                          type="number"
                          value={l.amount}
                          onChange={(e) =>
                            updateOpex(l.id, { amount: Number(e.target.value) || 0 })
                          }
                        />
                      </td>
                      <td className="p-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => removeOpex(l.id)}
                        >
                          Suppr.
                        </Button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={2} className="px-1 py-2 font-semibold">
                      Total
                    </td>
                    <td className="px-1 py-2 text-right font-semibold tabular-nums">
                      {fmtEuro(opex.reduce((s, l) => s + l.amount, 0))}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            }
          />
        </Panel>
      </div>
    </AppShell>
  );
}
