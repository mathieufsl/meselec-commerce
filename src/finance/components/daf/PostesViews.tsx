import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { KpiCard, KpiStrip, Panel } from "@/finance/components/daf/AppShell";
import { EmptyState } from "@/finance/components/daf/EmptyState";
import { editableFieldClassName, ManualEditHint } from "@/finance/components/daf/DataSourceStyles";
import { RecordCard, RecordCardList, ResponsiveRecords } from "@/finance/components/daf/Mobile";
import { MoneyText, ReadableTable, StatusPill } from "@/finance/components/daf/ReadableData";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { removeWithUndo } from "@/finance/lib/dafDestructiveActions";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { currentMonthKey, fmtEuro, fmtPct, labelMonth, uid } from "@/finance/lib/format";
import {
  buildSocialEngine,
  forecastNetForMonth,
  isLegacyZeroMonthlySeed,
} from "@/finance/lib/socialEngine";
import type { CcaForecast, PayrollLine, RecurringPayment } from "@/finance/lib/dafTypes";
import { cn } from "@/lib/utils";

function payrollMonthLabels(lines: PayrollLine[]): string[] {
  const first = lines.find((l) => l.monthly && Object.keys(l.monthly).length > 0);
  return first ? Object.keys(first.monthly!) : [];
}

function totalSocialChargesRate(a: {
  urssafRate: number;
  mutuelleRate: number;
  retraiteRate: number;
  cibtpRate?: number;
}) {
  return a.urssafRate + a.mutuelleRate + a.retraiteRate + (a.cibtpRate ?? 0);
}

function RatePercentInput({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  value: number;
  onChange: (decimalRate: number) => void;
}) {
  const pctDisplay = Number((value * 100).toFixed(2));
  return (
    <div className="rounded-xl border bg-card p-2.5 sm:p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="relative mt-1">
        <Input
          type="number"
          step="0.1"
          min={0}
          value={Number.isFinite(pctDisplay) ? pctDisplay : 0}
          onChange={(e) => onChange((Number(e.target.value) || 0) / 100)}
          className={editableFieldClassName("pr-8")}
          aria-label={label}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          %
        </span>
      </div>
      <ManualEditHint className="mt-1" />
      {help ? <p className="mt-1 text-[10px] leading-snug text-muted-foreground">{help}</p> : null}
    </div>
  );
}

function payrollLineMatchesQuery(line: PayrollLine, needle: string): boolean {
  if (!needle) return true;
  return [line.fullName, line.category, line.sector, line.status]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function isManualPayrollLine(line: PayrollLine): boolean {
  return line.source !== "suivi";
}

function PayrollTextField({
  value,
  ariaLabel,
  className,
  onChange,
}: {
  value: string;
  ariaLabel: string;
  className?: string;
  onChange: (next: string) => void;
}) {
  return (
    <Input
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={editableFieldClassName(cn("h-8 text-xs", className))}
    />
  );
}

function PayrollNetField({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  return (
    <Input
      type="number"
      step="1"
      min={0}
      value={Number.isFinite(value) ? value : 0}
      aria-label="Net / mois"
      onChange={(e) => onChange(Number(e.target.value) || 0)}
      className={editableFieldClassName("h-8 text-right text-xs tabular-nums")}
    />
  );
}

/** Montant d'un mois pour une ligne manuelle : vide = repli sur netMonthly. */
function PayrollMonthField({
  value,
  placeholder,
  monthLabel,
  onChange,
}: {
  value: number | undefined;
  placeholder: number;
  monthLabel: string;
  onChange: (next: number | undefined) => void;
}) {
  return (
    <Input
      type="number"
      step="1"
      min={0}
      value={value != null && Number.isFinite(value) ? value : ""}
      placeholder={Number.isFinite(placeholder) ? String(placeholder) : ""}
      aria-label={`Net ${monthLabel}`}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") {
          onChange(undefined);
          return;
        }
        onChange(Number(raw) || 0);
      }}
      className={editableFieldClassName("h-8 min-w-[5.5rem] text-right text-xs tabular-nums")}
    />
  );
}

function manualMonthlyValue(line: PayrollLine, monthKey: string): number | undefined {
  const monthly = line.monthly;
  if (!monthly || !(monthKey in monthly)) return undefined;
  if (isLegacyZeroMonthlySeed(monthly)) return undefined;
  return monthly[monthKey];
}

function withManualMonthAmount(
  line: PayrollLine,
  monthKey: string,
  amount: number | undefined,
): PayrollLine {
  const monthly = { ...(line.monthly ?? {}) };
  if (isLegacyZeroMonthlySeed(monthly)) {
    for (const k of Object.keys(monthly)) {
      if (/^\d{4}-\d{2}$/.test(k)) delete monthly[k];
    }
  }
  if (amount == null) delete monthly[monthKey];
  else monthly[monthKey] = amount;
  return { ...line, monthly: Object.keys(monthly).length ? monthly : undefined };
}

function socialSourceLabel(source: "excel" | "rates" | "erp"): string {
  if (source === "erp") return "ERP Pennylane";
  if (source === "excel") return "Excel";
  return "Taux";
}

function isPayrollLineActive(line: PayrollLine): boolean {
  if (!line.active) return false;
  const status = (line.status || "").toLowerCase();
  return !(status.includes("archivé") || status.includes("archive") || status.includes("sorti"));
}

/** Fenêtre de 4 mois autour du mois focus (clés YYYY-MM). */
function monthWindowAround(all: string[], focus: string, count = 4): string[] {
  const keys = all.filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (keys.length === 0) return [];
  const idx = keys.indexOf(focus);
  if (idx < 0) return keys.slice(0, count);
  const start = Math.max(0, Math.min(idx - 1, keys.length - count));
  return keys.slice(start, start + count);
}

export function PostesSocialView() {
  const store = useDafStore();
  const { isConsolidated } = useCompanySelection();
  const a = store.payrollAssumptions;
  const [payrollQuery, setPayrollQuery] = useState("");
  const [actifsOnly, setActifsOnly] = useState(true);
  const [editManuels, setEditManuels] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [decaissementsOpen, setDecaissementsOpen] = useState(false);
  const todayKey = currentMonthKey();
  const [focusMonth, setFocusMonth] = useState(todayKey);

  const monthLabels = payrollMonthLabels(store.payrollLines);
  const forecastMonths = useMemo(
    () => getPnlBudgetMonths(store.settings).filter((m) => m >= "2026-06"),
    [store.settings.fiscalYearStart, store.settings.fiscalYearEnd],
  );
  const socialEngine = useMemo(
    () => buildSocialEngine(store, forecastMonths),
    [
      store.payrollLines,
      store.payrollAssumptions,
      store.socialDisbursements,
      store.socialEngineMode,
      store.trialBalanceRowsByMonth,
      forecastMonths,
    ],
  );

  const allMonthKeys = useMemo(() => {
    const fromLines = monthLabels.filter((m) => /^\d{4}-\d{2}$/.test(m));
    if (fromLines.length) return [...fromLines].sort();
    return forecastMonths;
  }, [monthLabels, forecastMonths]);

  const effectiveFocus = allMonthKeys.includes(focusMonth)
    ? focusMonth
    : allMonthKeys.includes(todayKey)
      ? todayKey
      : (allMonthKeys[0] ?? todayKey);

  const visibleMonths = useMemo(
    () => monthWindowAround(allMonthKeys, effectiveFocus, 4),
    [allMonthKeys, effectiveFocus],
  );

  const filteredPayrollLines = useMemo(() => {
    const needle = payrollQuery.trim().toLowerCase();
    return store.payrollLines.filter((line) => {
      if (actifsOnly && !isPayrollLineActive(line)) return false;
      return payrollLineMatchesQuery(line, needle);
    });
  }, [store.payrollLines, payrollQuery, actifsOnly]);

  const disbursementRows =
    socialEngine.disbursementRows.length > 0
      ? socialEngine.disbursementRows
      : (store.socialDisbursements ?? []);
  const focusBreakdown = socialEngine.byMonth[effectiveFocus];
  const socialNet =
    focusBreakdown?.netTotal ??
    store.payrollLines.filter((p) => isPayrollLineActive(p)).reduce((s, p) => s + p.netMonthly, 0);
  const socialCharges = focusBreakdown
    ? focusBreakdown.totalDisbursements - focusBreakdown.netTotal
    : socialNet * totalSocialChargesRate(a);
  const socialCout = focusBreakdown?.totalDisbursements ?? socialNet + socialCharges;

  const organismCards = [
    { label: "URSSAF", amount: focusBreakdown?.urssaf ?? socialNet * a.urssafRate },
    { label: "Mutuelle", amount: focusBreakdown?.mutuelle ?? socialNet * a.mutuelleRate },
    { label: "Retraite", amount: focusBreakdown?.retraite ?? socialNet * a.retraiteRate },
    { label: "CIBTP", amount: focusBreakdown?.cibtp ?? socialNet * (a.cibtpRate ?? 0) },
  ];

  function patchPayroll(id: string, patch: Partial<PayrollLine>) {
    setDafStore((s) => ({
      ...s,
      payrollLines: s.payrollLines.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    }));
  }

  function patchPayrollMonth(id: string, monthKey: string, amount: number | undefined) {
    setDafStore((s) => ({
      ...s,
      payrollLines: s.payrollLines.map((line) =>
        line.id === id ? withManualMonthAmount(line, monthKey, amount) : line,
      ),
    }));
  }

  function addPayroll() {
    if (isConsolidated) return;
    setPayrollQuery("");
    setActifsOnly(false);
    setEditManuels(true);
    const row: PayrollLine = {
      id: uid(),
      fullName: "Nouvel employé",
      category: "Junior",
      sector: "EP",
      status: "Actif",
      netMonthly: 1800,
      monthly: {},
      active: true,
    };
    setDafStore((s) => ({ ...s, payrollLines: [row, ...s.payrollLines] }));
  }

  function shiftFocus(delta: number) {
    const idx = allMonthKeys.indexOf(effectiveFocus);
    if (idx < 0) return;
    const next = allMonthKeys[idx + delta];
    if (next) setFocusMonth(next);
  }

  const socialDebtTotal = (store.socialDebt ?? []).reduce((s, d) => s + d.amount, 0);
  const hasDebt = (store.socialDebt ?? []).length > 0;
  const payrollFilterActive = payrollQuery.trim().length > 0 || actifsOnly;
  const payrollTitle = payrollFilterActive
    ? `Collaborateurs (${filteredPayrollLines.length} / ${store.payrollLines.length})`
    : `Collaborateurs (${store.payrollLines.length})`;
  const payrollEmpty = payrollQuery.trim()
    ? "Aucun collaborateur ne correspond à la recherche"
    : actifsOnly
      ? "Aucun collaborateur actif"
      : "Aucun collaborateur";
  const sourceChip = socialSourceLabel(socialEngine.source);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={() => shiftFocus(-1)}
            disabled={allMonthKeys.indexOf(effectiveFocus) <= 0}
            aria-label="Mois précédent"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[5.5rem] text-center text-sm font-semibold capitalize">
            {labelMonth(effectiveFocus)}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={() => shiftFocus(1)}
            disabled={allMonthKeys.indexOf(effectiveFocus) >= allMonthKeys.length - 1}
            aria-label="Mois suivant"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <span className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          Source · {sourceChip}
        </span>
      </div>

      <KpiStrip
        items={[
          { label: "Net", value: fmtEuro(socialNet), hint: labelMonth(effectiveFocus) },
          { label: "Charges", value: fmtEuro(socialCharges) },
          {
            label: "Coût total",
            value: fmtEuro(socialCout),
            hint: `Taux ${fmtPct(totalSocialChargesRate(a))}`,
          },
        ]}
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {organismCards.map((o) => (
          <div key={o.label} className="rounded-xl border border-border/60 bg-card px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">{o.label}</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">{fmtEuro(o.amount)}</p>
          </div>
        ))}
      </div>

      <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", advancedOpen && "rotate-180")}
            />
            Réglages (source & taux)
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Source prévisionnel</span>
            {(
              [
                ["auto", "Auto"],
                ["erp", "ERP"],
                ["rates", "Taux"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                size="sm"
                variant={(store.socialEngineMode ?? "auto") === mode ? "default" : "outline"}
                className="h-7 text-[11px]"
                onClick={() => setDafStore((s) => ({ ...s, socialEngineMode: mode }))}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <RatePercentInput
              label="URSSAF"
              value={a.urssafRate}
              onChange={(urssafRate) =>
                setDafStore((s) => ({
                  ...s,
                  payrollAssumptions: { ...s.payrollAssumptions, urssafRate },
                }))
              }
            />
            <RatePercentInput
              label="Mutuelle"
              value={a.mutuelleRate}
              onChange={(mutuelleRate) =>
                setDafStore((s) => ({
                  ...s,
                  payrollAssumptions: { ...s.payrollAssumptions, mutuelleRate },
                }))
              }
            />
            <RatePercentInput
              label="Retraite"
              value={a.retraiteRate}
              onChange={(retraiteRate) =>
                setDafStore((s) => ({
                  ...s,
                  payrollAssumptions: { ...s.payrollAssumptions, retraiteRate },
                }))
              }
            />
            <RatePercentInput
              label="CIBTP"
              value={a.cibtpRate ?? 0}
              onChange={(cibtpRate) =>
                setDafStore((s) => ({
                  ...s,
                  payrollAssumptions: { ...s.payrollAssumptions, cibtpRate },
                }))
              }
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Les taux ne s’appliquent que si la source active est « Taux » (ou Auto sans Excel/ERP).
          </p>
        </CollapsibleContent>
      </Collapsible>

      <Panel
        title={payrollTitle}
        bodyClassName="p-3 sm:p-4"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {!isConsolidated ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                onClick={addPayroll}
                title="Ajout exceptionnel (hors Suivi)"
              >
                + Manuel
              </Button>
            ) : null}
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={payrollQuery}
              onChange={(e) => setPayrollQuery(e.target.value)}
              placeholder="Rechercher un nom…"
              className="h-8 pl-8 text-xs"
              aria-label="Filtrer les collaborateurs"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              className="rounded border-border"
              checked={actifsOnly}
              onChange={(e) => setActifsOnly(e.target.checked)}
            />
            Actifs
          </label>
          {!isConsolidated ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                className="rounded border-border"
                checked={editManuels}
                onChange={(e) => setEditManuels(e.target.checked)}
              />
              Éditer manuels
            </label>
          ) : null}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Données Suivi / ERP en lecture seule
          {isConsolidated ? " · vue consolidée" : ""}.
        </p>
        <ResponsiveRecords
          cards={
            <RecordCardList empty={payrollEmpty}>
              {filteredPayrollLines.map((p) => {
                const manual = editManuels && isManualPayrollLine(p) && !isConsolidated;
                const netFocus = forecastNetForMonth(p, effectiveFocus);
                return (
                  <RecordCard
                    key={p.id}
                    title={
                      manual ? (
                        <PayrollTextField
                          value={p.fullName}
                          ariaLabel="Nom"
                          onChange={(fullName) => patchPayroll(p.id, { fullName })}
                        />
                      ) : (
                        p.fullName
                      )
                    }
                    subtitle={p.status}
                    amount={
                      manual ? (
                        <PayrollNetField
                          value={p.netMonthly}
                          onChange={(netMonthly) => patchPayroll(p.id, { netMonthly })}
                        />
                      ) : (
                        fmtEuro(netFocus || p.netMonthly)
                      )
                    }
                    amountLabel={`Net ${labelMonth(effectiveFocus)}`}
                    fields={visibleMonths.map((m) => ({
                      label: labelMonth(m),
                      value: manual ? (
                        <PayrollMonthField
                          value={manualMonthlyValue(p, m)}
                          placeholder={p.netMonthly}
                          monthLabel={labelMonth(m)}
                          onChange={(amount) => patchPayrollMonth(p.id, m, amount)}
                        />
                      ) : (
                        fmtEuro(forecastNetForMonth(p, m))
                      ),
                    }))}
                    actions={
                      manual ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            removeWithUndo(
                              "Collaborateur",
                              (s) => s.payrollLines,
                              (s, next) => ({ ...s, payrollLines: next }),
                              (x) => x.id === p.id,
                            )
                          }
                        >
                          Supprimer
                        </Button>
                      ) : null
                    }
                  />
                );
              })}
            </RecordCardList>
          }
          table={
            <ScrollArea className="w-full">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 bg-card">Nom</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead className="text-right">Net / mois</TableHead>
                    {visibleMonths.map((m) => (
                      <TableHead key={m} className="text-right whitespace-nowrap">
                        {labelMonth(m)}
                      </TableHead>
                    ))}
                    {editManuels ? <TableHead /> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPayrollLines.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3 + visibleMonths.length + (editManuels ? 1 : 0)}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {payrollEmpty}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredPayrollLines.map((p) => {
                      const manual = editManuels && isManualPayrollLine(p) && !isConsolidated;
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="sticky left-0 z-10 bg-card min-w-[160px]">
                            {manual ? (
                              <PayrollTextField
                                value={p.fullName}
                                ariaLabel="Nom"
                                onChange={(fullName) => patchPayroll(p.id, { fullName })}
                              />
                            ) : (
                              <span className="whitespace-nowrap font-medium">{p.fullName}</span>
                            )}
                          </TableCell>
                          <TableCell className="min-w-[90px]">
                            {manual ? (
                              <PayrollTextField
                                value={p.status}
                                ariaLabel="Statut"
                                onChange={(status) => patchPayroll(p.id, { status })}
                              />
                            ) : (
                              <StatusPill
                                label={p.status}
                                toneClass={
                                  isPayrollLineActive(p)
                                    ? "bg-success-subtle text-success"
                                    : "bg-muted text-muted-foreground"
                                }
                              />
                            )}
                          </TableCell>
                          <TableCell className="min-w-[110px] text-right tabular-nums">
                            {manual ? (
                              <PayrollNetField
                                value={p.netMonthly}
                                onChange={(netMonthly) => patchPayroll(p.id, { netMonthly })}
                              />
                            ) : (
                              <MoneyText value={p.netMonthly} />
                            )}
                          </TableCell>
                          {visibleMonths.map((m) => (
                            <TableCell key={m} className="text-right tabular-nums text-xs">
                              {manual ? (
                                <PayrollMonthField
                                  value={manualMonthlyValue(p, m)}
                                  placeholder={p.netMonthly}
                                  monthLabel={labelMonth(m)}
                                  onChange={(amount) => patchPayrollMonth(p.id, m, amount)}
                                />
                              ) : (
                                <span className="text-muted-foreground">
                                  {fmtEuro(forecastNetForMonth(p, m))}
                                </span>
                              )}
                            </TableCell>
                          ))}
                          {editManuels ? (
                            <TableCell>
                              {manual ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    removeWithUndo(
                                      "Collaborateur",
                                      (s) => s.payrollLines,
                                      (s, next) => ({ ...s, payrollLines: next }),
                                      (x) => x.id === p.id,
                                    )
                                  }
                                >
                                  Suppr.
                                </Button>
                              ) : null}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
          }
        />
      </Panel>

      {disbursementRows.length > 0 ? (
        <Collapsible open={decaissementsOpen} onOpenChange={setDecaissementsOpen}>
          <div className="rounded-xl border border-border/60 bg-card">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold"
              >
                <span>
                  {socialEngine.fromImport
                    ? "Décaissements (Excel)"
                    : "Décaissements (détail mensuel)"}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    decaissementsOpen && "rotate-180",
                  )}
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="border-t border-border/50 px-2 pb-3">
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky left-0 z-10 bg-card">Poste</TableHead>
                        {(socialEngine.fromImport ? monthLabels : forecastMonths).map((m) => (
                          <TableHead key={m} className="text-right whitespace-nowrap">
                            {socialEngine.fromImport ? m : labelMonth(m)}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(socialEngine.fromImport
                        ? (store.socialDisbursements ?? [])
                        : disbursementRows
                      ).map((row) => (
                        <TableRow key={row.label}>
                          <TableCell className="sticky left-0 z-10 bg-card whitespace-nowrap text-sm">
                            {row.label}
                          </TableCell>
                          {(socialEngine.fromImport ? monthLabels : forecastMonths).map((m) => (
                            <TableCell key={m} className="text-right tabular-nums text-xs">
                              {row.monthly[m] ? fmtEuro(row.monthly[m]) : ""}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      ) : null}

      {hasDebt ? (
        <Collapsible defaultOpen>
          <div className="rounded-xl border border-border/60 bg-card">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold"
              >
                <span>
                  {store.socialDebtDateLabel || "Dette sociale"} · {fmtEuro(socialDebtTotal)}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="border-t border-border/50 px-2 pb-3">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Organisme</TableHead>
                      <TableHead className="text-right">Montant</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(store.socialDebt ?? []).map((d) => (
                      <TableRow key={d.organism}>
                        <TableCell>{d.organism}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(d.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell className="font-semibold">Total</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {fmtEuro(socialDebtTotal)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      ) : null}
    </div>
  );
}

export function PostesPrelevementsView() {
  const store = useDafStore();

  function addRecurring() {
    const row: RecurringPayment = {
      id: uid(),
      accountNumber: "6",
      accountLabel: "Nouveau prélèvement",
      providerName: "Prestataire",
      periodicity: "mensuel",
      amountHt: 0,
      amountTva: 0,
      amountTtc: 0,
      active: true,
    };
    setDafStore((s) => ({ ...s, recurringPayments: [...s.recurringPayments, row] }));
  }

  if (store.recurringPayments.length === 0) {
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <Button size="sm" onClick={addRecurring}>
            Ajouter
          </Button>
        </div>
        <EmptyState
          title="Aucun prélèvement"
          description="Ajoutez les prélèvements récurrents à suivre."
          actionLabel="Ajouter"
          onAction={addRecurring}
        />
      </div>
    );
  }

  return (
    <Panel
      title={`Prélèvements (${store.recurringPayments.length})`}
      bodyClassName="p-0"
      actions={
        <Button size="sm" onClick={addRecurring}>
          Ajouter
        </Button>
      }
    >
      <ReadableTable
        rows={store.recurringPayments}
        empty="Aucun prélèvement"
        columns={[
          {
            id: "provider",
            header: "Prestataire",
            cell: (p) => <span className="font-medium">{p.providerName}</span>,
          },
          {
            id: "label",
            header: "Libellé",
            hideIfEmpty: (p) => p.accountLabel,
            cell: (p) => <span className="text-muted-foreground">{p.accountLabel}</span>,
          },
          {
            id: "period",
            header: "Périodicité",
            cell: (p) => p.periodicity,
          },
          {
            id: "ttc",
            header: "TTC / mois",
            align: "right",
            cell: (p) => <MoneyText value={p.amountTtc} />,
          },
          {
            id: "annual",
            header: "Budget annuel",
            align: "right",
            hideIfEmpty: (p) => p.annualBudget,
            cell: (p) => (p.annualBudget ? <MoneyText value={p.annualBudget} muted /> : null),
          },
          {
            id: "actions",
            header: "",
            align: "right",
            cell: (p) => (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() =>
                  removeWithUndo(
                    "Prélèvement",
                    (s) => s.recurringPayments,
                    (s, next) => ({ ...s, recurringPayments: next }),
                    (x) => x.id === p.id,
                  )
                }
              >
                Suppr.
              </Button>
            ),
          },
        ]}
      />
    </Panel>
  );
}

export function PostesCcaView() {
  const store = useDafStore();
  const month = currentMonthKey();

  function addCca() {
    const row: CcaForecast = {
      id: uid(),
      accountNumber: "451",
      accountLabel: "C/C",
      monthKey: month,
      kind: "remboursement",
      amount: 0,
    };
    setDafStore((s) => ({ ...s, ccaForecast: [...s.ccaForecast, row] }));
  }

  if (store.ccaForecast.length === 0) {
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <Button size="sm" onClick={addCca}>
            Ajouter
          </Button>
        </div>
        <EmptyState
          title="Aucun mouvement C/C"
          description="Ajoutez les prévisions de comptes courants."
          actionLabel="Ajouter"
          onAction={addCca}
        />
      </div>
    );
  }

  return (
    <Panel
      title={`Comptes courants (${store.ccaForecast.length})`}
      bodyClassName="p-0"
      actions={
        <Button size="sm" onClick={addCca}>
          Ajouter
        </Button>
      }
    >
      <ReadableTable
        rows={store.ccaForecast}
        columns={[
          {
            id: "label",
            header: "Libellé",
            cell: (r) => <span className="font-medium">{r.accountLabel}</span>,
          },
          {
            id: "kind",
            header: "Type",
            cell: (r) => (
              <StatusPill
                label={r.kind}
                toneClass={
                  r.kind === "remboursement"
                    ? "bg-success-subtle text-success"
                    : "bg-info-subtle text-info"
                }
              />
            ),
          },
          {
            id: "month",
            header: "Mois",
            cell: (r) => labelMonth(r.monthKey),
          },
          {
            id: "amount",
            header: "Montant",
            align: "right",
            cell: (r) => <MoneyText value={r.amount} />,
          },
          {
            id: "actions",
            header: "",
            align: "right",
            cell: (r) => (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() =>
                  removeWithUndo(
                    "C/C",
                    (s) => s.ccaForecast,
                    (s, next) => ({ ...s, ccaForecast: next }),
                    (x) => x.id === r.id,
                  )
                }
              >
                Suppr.
              </Button>
            ),
          },
        ]}
      />
    </Panel>
  );
}

export function PostesTvaView() {
  const store = useDafStore();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <div className="rounded-xl border bg-card p-2.5 sm:p-3">
          <p className="text-xs text-muted-foreground">Taux TVA standard</p>
          <Input
            type="number"
            step="0.01"
            value={store.settings.tvaStandardRate}
            onChange={(e) =>
              setDafStore((s) => ({
                ...s,
                settings: { ...s.settings, tvaStandardRate: Number(e.target.value) || 0 },
              }))
            }
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {fmtPct(store.settings.tvaStandardRate)}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-2.5 sm:p-3">
          <p className="text-xs text-muted-foreground">Crédit TVA reporté</p>
          <Input
            type="number"
            value={store.settings.tvaCreditReported}
            onChange={(e) =>
              setDafStore((s) => ({
                ...s,
                settings: { ...s.settings, tvaCreditReported: Number(e.target.value) || 0 },
              }))
            }
          />
        </div>
        <KpiCard label="Crédit reporté" value={fmtEuro(store.settings.tvaCreditReported)} />
      </div>
      <Panel title="Cadrage">
        <p className="text-sm text-muted-foreground">
          La TVA nette du forecast est recalculée automatiquement à partir des encaissements et
          décaissements (taux {fmtPct(store.settings.tvaStandardRate)}). Ajustez le crédit reporté
          pour caler le modèle Excel.
        </p>
      </Panel>
    </div>
  );
}
