import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { varianceBg } from "@/finance/components/daf/AppShell";
import { getPnlBudgetMonths, PNL_MONTH_LABELS, type PnLMonthKey } from "@/finance/data/pnlTemplate";
import {
  resolveSyncCodes,
  usePennylaneSyncWithProgress,
} from "@/finance/hooks/usePennylaneSyncWithProgress";
import { persistPnlCustomLineEdit, persistPnlForecastEdit } from "@/finance/lib/budgetPersist";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { fmtEuro, uid } from "@/finance/lib/format";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { isPnlCustomLineId, type PnLComputedLine } from "@/finance/lib/pnlEngine";
import { cn } from "@/lib/utils";
import type { PnlCustomLine } from "@/finance/lib/dafTypes";

function parseForecastAmount(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, "").replace(/\u00a0/g, "").replace(/€/g, "").replace(",", ".");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const ACCOUNT_W = 120;
const LABEL_W = 280;
const STICKY_SHADOW = "shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]";

function displayLabel(label: string): string {
  return label.replace(/^\s*↳\s*/, "").trim();
}

function isSubAccount(row: PnLComputedLine): boolean {
  return row.level >= 2 || row.label.startsWith("↳");
}

function isParentAccount(row: PnLComputedLine): boolean {
  return row.kind === "detail" && row.level === 1 && !isSubAccount(row);
}

function lineKind(row: PnLComputedLine): "charge" | "revenue" | "result" {
  if (row.section === "produits" || row.id === "total_produits" || row.id === "produit") {
    return "revenue";
  }
  if (row.id === "resultat_avant_is" || row.section === "resultat") return "result";
  return "charge";
}

function buildChildrenByParent(lines: PnLComputedLine[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  let currentParent: string | null = null;
  for (const line of lines) {
    if (line.kind === "section" || line.kind === "subtotal" || line.kind === "kpi") {
      currentParent = null;
      continue;
    }
    if (isParentAccount(line)) {
      currentParent = line.id;
      if (!map.has(line.id)) map.set(line.id, []);
      continue;
    }
    if (isSubAccount(line) && currentParent) {
      map.get(currentParent)!.push(line.id);
    } else {
      currentParent = null;
    }
  }
  return map;
}

function filterPnLLines(lines: PnLComputedLine[], query: string): PnLComputedLine[] {
  const trimmed = query.trim();
  if (!trimmed) return lines;
  const childrenByParent = buildChildrenByParent(lines);
  const parentOfChild = new Map<string, string>();
  for (const [parentId, childIds] of childrenByParent) {
    for (const childId of childIds) parentOfChild.set(childId, parentId);
  }
  const q = trimmed.toLowerCase();
  const visibleIds = new Set<string>();
  for (const line of lines) {
    if (line.kind === "section") continue;
    const hay =
      `${displayLabel(line.label)} ${line.accountNumber ?? ""} ${line.category ?? ""}`.toLowerCase();
    if (!hay.includes(q)) continue;
    visibleIds.add(line.id);
    const parentId = parentOfChild.get(line.id);
    if (parentId) visibleIds.add(parentId);
    for (const childId of childrenByParent.get(line.id) ?? []) visibleIds.add(childId);
  }
  return lines.filter((line) => {
    if (line.kind === "section") {
      const idx = lines.indexOf(line);
      for (let i = idx + 1; i < lines.length; i++) {
        const next = lines[i];
        if (!next || next.kind === "section") break;
        if (visibleIds.has(next.id)) return true;
      }
      return false;
    }
    return visibleIds.has(line.id);
  });
}

function canEditForecast(line: PnLComputedLine): boolean {
  return line.kind === "detail" && (!line.sumOf?.length || !!line.plannedMonthly);
}

function fmtCell(n: number): string {
  return n === 0 ? "" : fmtEuro(n);
}

export function PnLBudgetGrid({
  title = "P&L Budget",
}: {
  title?: string;
}) {
  const store = useDafStore();
  const { selectedSocieteIds, isConsolidated } = useCompanySelection();
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const months = useMemo(
    () => getPnlBudgetMonths(store.settings) as PnLMonthKey[],
    [store.settings.fiscalYearStart, store.settings.fiscalYearEnd],
  );
  const { lines, kpis } = useMemo(
    () => buildPnLReportForStore(store, months),
    [
      store.trialBalanceRowsByMonth,
      store.pnlForecastOverrides,
      store.pnlCustomLines,
      store.payrollLines,
      store.payrollAssumptions,
      months,
    ],
  );

  const childrenByParent = useMemo(() => buildChildrenByParent(lines), [lines]);
  const parentOfChild = useMemo(() => {
    const map = new Map<string, string>();
    for (const [parentId, childIds] of childrenByParent) {
      for (const childId of childIds) map.set(childId, parentId);
    }
    return map;
  }, [childrenByParent]);

  const [searchQuery, setSearchQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftAccount, setDraftAccount] = useState("");
  const [draftSection, setDraftSection] = useState<"produits" | "charges">("charges");
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const [parentId, kids] of childrenByParent) {
      if (kids.length) initial.add(parentId);
    }
    return initial;
  });
  const [enteteSlot, setEnteteSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const maj = () => setEnteteSlot(mq.matches ? document.getElementById("daf-header-slot") : null);
    maj();
    mq.addEventListener("change", maj);
    return () => mq.removeEventListener("change", maj);
  }, []);

  const searchFiltered = useMemo(
    () => filterPnLLines(lines, searchQuery),
    [lines, searchQuery],
  );

  const filteredLines = useMemo(() => {
    if (collapsedParents.size === 0) return searchFiltered;
    return searchFiltered.filter((line) => {
      if (!isSubAccount(line)) return true;
      const parentId = parentOfChild.get(line.id);
      if (!parentId) return true;
      return !collapsedParents.has(parentId);
    });
  }, [searchFiltered, collapsedParents, parentOfChild]);

  const dataRowCount = filteredLines.filter((l) => l.kind !== "section").length;
  const totalDataRows = lines.filter((l) => l.kind !== "section").length;

  function toggleParent(id: string) {
    setCollapsedParents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function expandAll() {
    setCollapsedParents(new Set());
  }

  function collapseAll() {
    const next = new Set<string>();
    for (const [parentId, kids] of childrenByParent) {
      if (kids.length) next.add(parentId);
    }
    setCollapsedParents(next);
  }

  function setForecast(lineId: string, month: string, amount: number) {
    const row = lines.find((l) => l.id === lineId);
    setDafStore((s) => ({
      ...s,
      pnlForecastOverrides: {
        ...s.pnlForecastOverrides,
        [lineId]: {
          ...(s.pnlForecastOverrides[lineId] ?? {}),
          [month]: amount,
        },
      },
    }));
    persistPnlForecastEdit({
      lineId,
      accountNumber: row?.accountNumber ?? null,
      accountLabel: row ? displayLabel(row.label) : lineId,
      category: row?.category ?? null,
      monthKey: month,
      amount,
    });
  }

  function addCustomLine() {
    const label = draftLabel.trim();
    if (!label) return;
    const accountNumber = draftAccount.replace(/\D/g, "") || undefined;
    const line: PnlCustomLine = {
      id: `custom:${uid()}`,
      label,
      section: draftSection,
      ...(accountNumber ? { accountNumber } : {}),
      category: "Hors mapping",
    };
    setDafStore((s) => ({
      ...s,
      pnlCustomLines: [...(s.pnlCustomLines ?? []), line],
    }));
    persistPnlCustomLineEdit({
      lineId: line.id,
      label: line.label,
      section: line.section,
      accountNumber: line.accountNumber ?? null,
      category: line.category ?? null,
    });
    setDraftLabel("");
    setDraftAccount("");
    setAddOpen(false);
  }

  function removeCustomLine(lineId: string) {
    const existing = (store.pnlCustomLines ?? []).find((l) => l.id === lineId);
    if (!existing) return;
    setDafStore((s) => {
      const nextOverrides = { ...s.pnlForecastOverrides };
      delete nextOverrides[lineId];
      return {
        ...s,
        pnlCustomLines: (s.pnlCustomLines ?? []).filter((l) => l.id !== lineId),
        pnlForecastOverrides: nextOverrides,
      };
    });
    persistPnlCustomLineEdit({
      lineId,
      label: existing.label,
      section: existing.section,
      accountNumber: existing.accountNumber ?? null,
      category: existing.category ?? null,
      deleted: true,
    });
  }

  const toolbar = (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <div className="min-w-0 shrink">
        <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          Analyses
        </p>
        <h1 className="truncate text-lg font-semibold leading-none tracking-tight">Budget</h1>
      </div>
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        <div className="relative min-w-[11rem] flex-1 sm:w-52 sm:flex-none">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 w-full bg-background pl-8 text-[12px]"
            placeholder="Rechercher compte / libellé…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1 px-2.5 text-[11px]"
          onClick={() => setAddOpen((v) => !v)}
        >
          <Plus className="h-3.5 w-3.5" />
          Ajouter une ligne
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1 px-2.5 text-[11px]"
          disabled={busy}
          onClick={() =>
            void runSync(resolveSyncCodes(selectedSocieteIds, isConsolidated), {
              mode: "light",
            })
          }
        >
          <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
          {busy ? "Sync…" : "Synchroniser"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1 px-2.5 text-[11px]"
          onClick={expandAll}
        >
          <ChevronsDownUp className="h-3.5 w-3.5" />
          Déplier
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1 px-2.5 text-[11px]"
          onClick={collapseAll}
        >
          <ChevronsUpDown className="h-3.5 w-3.5" />
          Replier
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--daf-panel)]">
      {dialog}
      {enteteSlot ? (
        createPortal(toolbar, enteteSlot)
      ) : (
        <div className="shrink-0 border-b border-[var(--daf-border)] bg-[var(--daf-row)] px-3 py-2 md:px-4">
          {toolbar}
        </div>
      )}
      <div className="shrink-0 border-b border-[var(--daf-border)] bg-[var(--daf-row)] px-3 py-2 md:px-4">
        <div className="flex min-w-0 items-stretch overflow-x-auto rounded-lg border border-[var(--daf-border)] bg-[var(--daf-panel)] shadow-[var(--daf-shadow-sm)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="hidden shrink-0 flex-col justify-center border-r border-[var(--daf-border)] px-3 py-2 sm:flex sm:min-w-[7.5rem]">
            <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--daf-accent)]">
              Cockpit
            </p>
            <p className="mt-0.5 text-[13px] font-semibold leading-tight text-[var(--daf-fg)]">
              {title}
            </p>
          </div>
          <KpiMetric
            label="Produits"
            planned={kpis.produitsPlanned}
            realised={kpis.produitsRealised}
          />
          <KpiMetric
            label="Charges"
            planned={kpis.chargesPlanned}
            realised={kpis.chargesRealised}
          />
          <KpiMetric
            label="Résultat"
            planned={kpis.resultatPlanned}
            realised={kpis.resultatRealised}
            result
            last
          />
        </div>
      </div>

      {addOpen ? (
        <div className="shrink-0 border-b border-[var(--daf-border)] bg-[var(--daf-row)] px-3 py-2.5 md:px-4">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCustomLine();
            }}
          >
            <div className="min-w-[8rem]">
              <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-[var(--daf-muted)]">
                Type
              </p>
              <div className="grid grid-cols-2 gap-0.5 rounded-md bg-[var(--daf-panel)] p-0.5">
                {(
                  [
                    ["produits", "Produit"],
                    ["charges", "Charge"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDraftSection(id)}
                    className={cn(
                      "rounded px-2 py-1.5 text-[11px] font-medium",
                      draftSection === id
                        ? "bg-[var(--daf-row)] shadow-sm text-[var(--daf-fg)]"
                        : "text-[var(--daf-muted)]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="min-w-[8rem] flex-1 sm:max-w-[10rem]">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-[var(--daf-muted)]">
                N° compte
              </span>
              <Input
                className="h-8 bg-[var(--daf-panel)] text-[12px]"
                value={draftAccount}
                onChange={(e) => setDraftAccount(e.target.value)}
                placeholder="optionnel"
              />
            </label>
            <label className="min-w-[12rem] flex-[2]">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-[var(--daf-muted)]">
                Libellé
              </span>
              <Input
                className="h-8 bg-[var(--daf-panel)] text-[12px]"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                placeholder="ex. Location nacelle hors mapping"
                required
                autoFocus
              />
            </label>
            <Button type="submit" size="sm" className="h-8 px-3 text-[11px]">
              Créer
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-[11px]"
              onClick={() => setAddOpen(false)}
            >
              Annuler
            </Button>
            <p className="basis-full text-[11px] text-[var(--daf-muted)]">
              Ligne hors template : saisis ensuite le forecast mois par mois. Si tu mets un n° de
              compte, le réalisé Pennylane s&apos;y accrochera à la sync.
            </p>
          </form>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[1280px] border-collapse text-[13px]">
          <thead className="sticky top-0 z-20">
            <tr className="border-b border-[var(--daf-border)] bg-[var(--daf-row)] text-[11px] font-medium text-[var(--daf-muted)]">
              <th
                rowSpan={2}
                className={cn(
                  "sticky left-0 z-[32] bg-[var(--daf-row)] px-3 py-2.5 text-left",
                  STICKY_SHADOW,
                )}
                style={{ width: ACCOUNT_W, minWidth: ACCOUNT_W, maxWidth: ACCOUNT_W }}
              >
                N° de compte
              </th>
              <th
                rowSpan={2}
                className={cn(
                  "sticky z-[31] bg-[var(--daf-row)] px-3 py-2.5 text-left",
                  STICKY_SHADOW,
                )}
                style={{ left: ACCOUNT_W, width: LABEL_W, minWidth: LABEL_W }}
              >
                Libellé du compte
              </th>
              {months.map((m) => (
                <th
                  key={m}
                  colSpan={2}
                  className="border-l border-[var(--daf-border)] bg-[var(--daf-row)] px-2 py-2.5 text-center"
                >
                  {PNL_MONTH_LABELS[m]}
                </th>
              ))}
              <th
                colSpan={2}
                className="border-l border-[var(--daf-border)] bg-[var(--daf-row)] px-2 py-2.5 text-center text-[var(--daf-fg)]"
              >
                TOTAL
              </th>
            </tr>
            <tr className="border-b border-[var(--daf-border)] bg-[var(--daf-row)] text-[10px] uppercase tracking-wide text-[var(--daf-muted)]">
              {months.map((m) => (
                <Fragment key={m}>
                  <th className="border-l border-[var(--daf-border)] bg-[var(--daf-row)] px-2 py-1 text-right font-medium text-[var(--daf-planned)]">
                    Forecast
                  </th>
                  <th className="border-l border-[var(--daf-border)] bg-[var(--daf-realised-soft)] px-2 py-1 text-right font-medium text-[var(--daf-realised)]">
                    Réalisé
                  </th>
                </Fragment>
              ))}
              <th className="border-l border-[var(--daf-border)] bg-[var(--daf-row)] px-2 py-1 text-right font-medium text-[var(--daf-planned)]">
                Forecast
              </th>
              <th className="border-l border-[var(--daf-border)] bg-[var(--daf-realised-soft-strong)] px-2 py-1 text-right font-medium text-[var(--daf-realised)]">
                Réalisé
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredLines.map((row) => {
              if (row.kind === "section") {
                return (
                  <tr key={row.id} className="border-b border-[var(--daf-border)] bg-[var(--daf-row)]">
                    <td
                      className={cn(
                        "sticky left-0 z-[10] bg-[var(--daf-row)]",
                        STICKY_SHADOW,
                      )}
                      style={{ width: ACCOUNT_W, maxWidth: ACCOUNT_W }}
                    />
                    <td
                      className={cn(
                        "sticky z-[9] bg-[var(--daf-row)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--daf-muted)]",
                        STICKY_SHADOW,
                      )}
                      style={{ left: ACCOUNT_W, minWidth: LABEL_W }}
                    >
                      {row.label}
                    </td>
                    <td
                      colSpan={months.length * 2 + 2}
                      className="bg-[var(--daf-row)]"
                    />
                  </tr>
                );
              }

              const childCount = childrenByParent.get(row.id)?.length ?? 0;
              const hasKids = childCount > 0;
              const collapsed = collapsedParents.has(row.id);
              const sub = isSubAccount(row);
              const parent = isParentAccount(row);
              const isHeader =
                row.kind === "kpi" || row.kind === "subtotal" || Boolean(row.bold);
              const muted = parent || isHeader;
              const editable = canEditForecast(row);
              const kind = lineKind(row);
              const surface = muted ? "var(--daf-row)" : "var(--daf-panel)";

              const label = displayLabel(row.label);
              const showCategory =
                parent &&
                !!row.category &&
                row.category.trim().toLowerCase() !== label.trim().toLowerCase();

              return (
                <tr
                  key={row.id}
                  className="group border-b border-[var(--daf-border)] hover:bg-[var(--daf-row)]"
                  style={{ backgroundColor: surface }}
                >
                  <td
                    className={cn(
                      "sticky left-0 z-[10] px-2.5 py-0.5 font-[family-name:var(--daf-mono)] text-[11px] whitespace-nowrap leading-tight",
                      STICKY_SHADOW,
                      sub ? "text-[var(--daf-muted)]" : "text-[var(--daf-fg)]",
                      (parent || isHeader) && "font-medium",
                      "group-hover:!bg-[var(--daf-row)]",
                    )}
                    style={{
                      width: ACCOUNT_W,
                      maxWidth: ACCOUNT_W,
                      backgroundColor: surface,
                    }}
                  >
                    {row.accountNumber ?? ""}
                  </td>
                  <td
                    className={cn(
                      "sticky z-[9] py-0.5 pr-2",
                      STICKY_SHADOW,
                      "group-hover:!bg-[var(--daf-row)]",
                    )}
                    style={{
                      left: ACCOUNT_W,
                      width: LABEL_W,
                      minWidth: LABEL_W,
                      backgroundColor: surface,
                    }}
                  >
                    <div
                      className={cn(
                        "flex items-center gap-1",
                        sub && "ml-3 border-l border-[var(--daf-border)] pl-2",
                      )}
                    >
                      {hasKids ? (
                        <button
                          type="button"
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--daf-muted)] hover:bg-[var(--daf-border)]"
                          aria-label={collapsed ? "Déplier" : "Replier"}
                          onClick={() => toggleParent(row.id)}
                        >
                          {collapsed ? (
                            <ChevronRight className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      ) : (
                        <span className={cn("inline-block w-4 shrink-0", sub && "hidden")} />
                      )}
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="flex items-center gap-1">
                          <span
                            className={cn(
                              "truncate text-[12px]",
                              parent && "font-semibold",
                              sub && "text-[11px] text-[var(--daf-muted)]",
                              row.kind === "subtotal" && "font-bold",
                              row.kind === "kpi" && "font-semibold",
                            )}
                          >
                            {label}
                          </span>
                          {hasKids ? (
                            <span className="inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--daf-border)] px-1 text-[9px] font-medium text-[var(--daf-muted)]">
                              {childCount}
                            </span>
                          ) : null}
                          {isPnlCustomLineId(row.id) ? (
                            <button
                              type="button"
                              className="ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--daf-muted)] hover:bg-[var(--daf-border)] hover:text-[var(--daf-fg)]"
                              title="Supprimer la ligne hors mapping"
                              aria-label="Supprimer la ligne"
                              onClick={() => removeCustomLine(row.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                        {showCategory || isPnlCustomLineId(row.id) ? (
                          <p className="truncate text-[9px] text-[var(--daf-muted)]">
                            {isPnlCustomLineId(row.id)
                              ? "Hors mapping"
                              : row.category}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  {months.map((m) => (
                    <MonthCells
                      key={m}
                      planned={row.planned[m] ?? 0}
                      realised={row.realised[m] ?? 0}
                      editable={editable}
                      kind={kind}
                      onChange={(v) => setForecast(row.id, m, v)}
                    />
                  ))}
                  <MonthCells
                    planned={row.planned.total}
                    realised={row.realised.total}
                    editable={false}
                    kind={kind}
                    strong
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--daf-border)] bg-[var(--daf-row)] px-3 py-2.5 text-[11px] text-[var(--daf-muted)] md:px-5">
        <span>
          1–{dataRowCount} sur {totalDataRows} ligne{totalDataRows > 1 ? "s" : ""}
          {searchQuery.trim() ? ` · filtre « ${searchQuery.trim()} »` : ""}
        </span>
      </footer>
    </div>
  );
}

function KpiMetric({
  label,
  planned,
  realised,
  result,
  last,
}: {
  label: string;
  planned: number;
  realised: number;
  result?: boolean;
  last?: boolean;
}) {
  const realisedTone = result
    ? realised < 0
      ? "text-[var(--daf-bad)]"
      : "text-[var(--daf-good)]"
    : "text-[var(--daf-realised)]";

  return (
    <div
      className={cn(
        "flex min-w-[9.5rem] flex-1 flex-col justify-center px-3 py-2 sm:min-w-[11rem]",
        !last && "border-r border-[var(--daf-border)]",
      )}
    >
      <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--daf-muted)]">
        {label}
      </p>
      <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
        <div className="min-w-0">
          <p className="text-[8px] font-semibold uppercase tracking-wide text-[var(--daf-planned)]/70">
            Forecast
          </p>
          <p
            className="truncate text-[12px] font-semibold tabular-nums text-[var(--daf-planned)]"
            style={{ fontFamily: "var(--daf-mono)" }}
          >
            {fmtEuro(planned)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[8px] font-semibold uppercase tracking-wide text-[var(--daf-realised)]/70">
            Réalisé
          </p>
          <p
            className={cn("truncate text-[12px] font-semibold tabular-nums", realisedTone)}
            style={{ fontFamily: "var(--daf-mono)" }}
          >
            {fmtEuro(realised)}
          </p>
        </div>
      </div>
    </div>
  );
}

function ForecastCell({
  value,
  editable,
  strong,
  onChange,
}: {
  value: number;
  editable: boolean;
  strong?: boolean;
  onChange?: (v: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const amount = Number.isFinite(value) ? value : 0;

  function startEdit() {
    if (!editable || !onChange) return;
    setDraft(amount === 0 ? "" : String(amount));
    setEditing(true);
  }

  function commit() {
    const parsed = parseForecastAmount(draft);
    if (parsed != null && parsed !== amount) onChange?.(parsed);
    setEditing(false);
  }

  return (
    <td
      className={cn(
        "border-l border-[var(--daf-border)] px-1.5 py-0.5 text-right font-[family-name:var(--daf-mono)] tabular-nums",
        strong
          ? "bg-[var(--daf-row)] font-semibold text-[var(--daf-fg)]"
          : "bg-[var(--color-primary-subtle)] text-[var(--color-primary-active)]",
        amount === 0 && !editing && "text-[var(--daf-muted)]/45",
      )}
    >
      {editable && editing ? (
        <input
          autoFocus
          inputMode="decimal"
          className="h-6 w-[6.75rem] rounded border border-[var(--color-primary-border)] bg-[var(--daf-panel)] px-1.5 text-right text-[12px] font-medium tabular-nums text-[var(--daf-fg)] outline-none ring-1 ring-[var(--color-primary)]/25"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : editable ? (
        <button
          type="button"
          onClick={startEdit}
          className={cn(
            "inline-flex h-6 min-w-[6.75rem] items-center justify-end rounded px-1.5 text-right text-[12px] font-semibold tabular-nums tracking-tight transition-colors",
            "hover:bg-[var(--daf-panel)]/80 hover:ring-1 hover:ring-[var(--color-primary-border)]",
            amount === 0 && "text-[var(--daf-muted)]/50 font-medium",
          )}
          title="Modifier le forecast"
        >
          {amount === 0 ? "—" : fmtEuro(amount)}
        </button>
      ) : (
        <span className="inline-block min-w-[6.75rem] px-1.5 text-[12px]">
          {fmtCell(amount)}
        </span>
      )}
    </td>
  );
}

function MonthCells({
  planned,
  realised,
  editable,
  onChange,
  strong,
  kind,
}: {
  planned: number;
  realised: number;
  editable: boolean;
  onChange?: (v: number) => void;
  strong?: boolean;
  kind: "charge" | "revenue" | "result";
}) {
  return (
    <>
      <ForecastCell
        value={planned}
        editable={editable}
        strong={strong}
        onChange={onChange}
      />
      <td
        className={cn(
          "border-l border-[var(--daf-border)] px-1.5 py-0.5 text-right font-[family-name:var(--daf-mono)] text-[12px] tabular-nums leading-tight text-[var(--daf-realised)]",
          strong ? "bg-[var(--daf-realised-soft-strong)] font-semibold" : "bg-[var(--daf-realised-soft)]",
          varianceBg(realised, planned, kind),
          realised === 0 && "text-[var(--daf-muted)]/50",
        )}
      >
        {fmtCell(realised)}
      </td>
    </>
  );
}
