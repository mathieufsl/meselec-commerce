import { useMemo, useState } from "react";
import { Calculator, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { euroK } from "@/finance/components/treso/Flottaison";
import { inferFluxDepuisCompte } from "@/finance/components/treso/GrilleMensuelle";
import { TRESO_FORECAST_TEMPLATE } from "@/finance/data/tresoForecastTemplate";
import { persistTresoForecastEdit } from "@/finance/lib/budgetPersist";
import { addMonthsIso, fmtMois, monthStartIso } from "@/finance/lib/treso/dates";
import type { TresoFluxManuel } from "@/finance/lib/treso/types";
import { cn } from "@/lib/utils";

/** Id stable des lignes budget (même convention que l'import Excel). */
export function forecastBudgetId(societeCode: string, compte: string, monthKey: string) {
  return `fcst:${societeCode}:${compte}:${monthKey}`;
}

function isBudgetEditableCompte(compte: string): boolean {
  const c = compte.trim().toUpperCase();
  if (!c || c === "451") return false;
  if (c.startsWith("706") || c.startsWith("467")) return false;
  if (c === "421" || c.startsWith("421") || c.startsWith("641")) return false;
  if (
    c.startsWith("431") ||
    c.startsWith("437") ||
    c.startsWith("442") ||
    c.startsWith("425") ||
    c.startsWith("645") ||
    c.startsWith("647")
  ) {
    return false;
  }
  if (c === "445" || c.startsWith("445") || c === "IS") return false;
  return true;
}

function ttcOf(m: TresoFluxManuel): number {
  return Math.round(m.montantHt * (1 + (m.tauxTva || 0)) * 100) / 100;
}

function parseEuros(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, "").replace(",", ".").replace(/€/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

type MonthCol = { key: string; label: string };

export function BudgetForecastEditor({
  societeCode,
  manuels,
  today,
  onSave,
  onDelete,
  onOpenGrille,
}: {
  societeCode: string;
  manuels: TresoFluxManuel[];
  today: string;
  onSave: (m: TresoFluxManuel) => void;
  onDelete: (id: string) => void;
  onOpenGrille?: () => void;
}) {
  const months = useMemo(() => {
    const cols: MonthCol[] = [];
    let cursor = monthStartIso(today);
    for (let i = 0; i < 8; i++) {
      cols.push({
        key: cursor.slice(0, 7),
        label: fmtMois(cursor),
      });
      cursor = addMonthsIso(cursor, 1, 1);
    }
    return cols;
  }, [today]);

  const accounts = useMemo(
    () =>
      TRESO_FORECAST_TEMPLATE.filter(
        (r) => r.kind === "account" && r.compte && isBudgetEditableCompte(r.compte),
      ),
    [],
  );

  const byId = useMemo(() => {
    const map = new Map<string, TresoFluxManuel>();
    for (const m of manuels) {
      if (m.id.startsWith("fcst:")) map.set(m.id, m);
    }
    return map;
  }, [manuels]);

  const [onlyFilled, setOnlyFilled] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const visibleAccounts = useMemo(() => {
    if (!onlyFilled) return accounts;
    return accounts.filter((row) =>
      months.some((m) => {
        const id = forecastBudgetId(societeCode, row.compte!, m.key);
        const cur = byId.get(id);
        return cur && ttcOf(cur) > 0.5;
      }),
    );
  }, [accounts, onlyFilled, months, societeCode, byId]);

  function displayValue(id: string, existing: TresoFluxManuel | undefined): string {
    if (drafts[id] != null) return drafts[id]!;
    if (!existing) return "";
    const ttc = ttcOf(existing);
    return Math.abs(ttc) < 0.005 ? "" : String(ttc);
  }

  function commit(rowCompte: string, rowLibelle: string, rowTva: number | undefined, monthKey: string) {
    const id = forecastBudgetId(societeCode, rowCompte, monthKey);
    const raw = drafts[id];
    if (raw == null) return;
    const parsed = parseEuros(raw);
    setDrafts((d) => {
      const next = { ...d };
      delete next[id];
      return next;
    });
    if (parsed == null) return;
    if (parsed <= 0) {
      if (byId.has(id)) {
        onDelete(id);
        persistTresoForecastEdit({
          id,
          compte: rowCompte,
          libelle: rowLibelle,
          monthKey,
          amount: 0,
          deleted: true,
          societeCode,
        });
      }
      return;
    }
    const tauxTva = rowTva ?? 0;
    const montantHt =
      tauxTva > 0 ? Math.round((parsed / (1 + tauxTva)) * 100) / 100 : parsed;
    const inferred = inferFluxDepuisCompte(rowCompte);
    const manuel: TresoFluxManuel = {
      id,
      societeCode,
      sens: inferred.sens,
      categorie: inferred.categorie,
      libelle: `${rowLibelle} (budget ${monthKey})`,
      compte: rowCompte,
      montantHt,
      tauxTva,
      date: `${monthKey}-15`,
      recurrence: "ponctuel",
      statut: "hypothese",
      ...(inferred.affacture != null ? { affacture: inferred.affacture } : {}),
    };
    onSave(manuel);
    persistTresoForecastEdit({
      id,
      compte: rowCompte,
      libelle: rowLibelle,
      monthKey,
      amount: parsed,
      societeCode,
      payload: { montantHt, tauxTva, sens: inferred.sens, categorie: inferred.categorie },
    });
  }

  const totByMonth = useMemo(() => {
    const out = new Map<string, { in: number; out: number }>();
    for (const m of months) out.set(m.key, { in: 0, out: 0 });
    for (const row of accounts) {
      for (const m of months) {
        const id = forecastBudgetId(societeCode, row.compte!, m.key);
        const cur = byId.get(id);
        if (!cur) continue;
        const ttc = ttcOf(cur);
        const bucket = out.get(m.key)!;
        if (cur.sens === "entree") bucket.in += ttc;
        else bucket.out += ttc;
      }
    }
    return out;
  }, [accounts, months, societeCode, byId]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Calculator className="h-4 w-4" />
            Budget Tréso Forecast
          </h2>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            Montants <span className="font-medium text-foreground">TTC prévus (F)</span> par compte
            Excel — ils alimentent la grille mensuelle. Vider une case = supprimer la ligne budget.
            CA, paie et TVA restent gérés ailleurs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenGrille ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 text-xs"
              onClick={onOpenGrille}
            >
              <LayoutGrid className="mr-1.5 h-3.5 w-3.5" />
              Voir la grille F/R
            </Button>
          ) : null}
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-xs">
            <input
              type="checkbox"
              className="accent-primary"
              checked={onlyFilled}
              onChange={(e) => setOnlyFilled(e.target.checked)}
            />
            Seulement les lignes renseignées
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {months.slice(0, 4).map((m) => {
          const t = totByMonth.get(m.key) ?? { in: 0, out: 0 };
          return (
            <div
              key={m.key}
              className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs tabular-nums"
            >
              <p className="font-medium capitalize text-muted-foreground">{m.label}</p>
              <p className="text-success">+{euroK(t.in)}</p>
              <p className="text-error">−{euroK(t.out)}</p>
            </div>
          );
        })}
      </div>

      <div className="max-h-[min(70dvh,calc(100dvh-14rem))] overflow-auto rounded-lg border border-border/70 bg-card">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-xs tabular-nums">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 min-w-[16rem] border-b border-r border-border/60 bg-muted px-3 py-2 text-left font-semibold">
                Compte / libellé
              </th>
              {months.map((m) => (
                <th
                  key={m.key}
                  className="sticky top-0 z-10 min-w-[6.5rem] border-b border-l border-border/60 bg-muted px-1.5 py-2 text-center font-semibold capitalize"
                >
                  {m.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.map((row) => (
              <tr key={row.id} className="hover:bg-muted/20">
                <td className="sticky left-0 z-10 border-b border-r border-border/40 bg-card px-3 py-1.5">
                  <div className="truncate font-medium" title={row.libelle}>
                    {row.libelle}
                  </div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    {[row.compte, row.affectation].filter(Boolean).join(" · ")}
                  </div>
                </td>
                {months.map((m) => {
                  const id = forecastBudgetId(societeCode, row.compte!, m.key);
                  const existing = byId.get(id);
                  return (
                    <td
                      key={m.key}
                      className="border-b border-l border-border/40 px-1 py-1 text-right"
                    >
                      <Input
                        inputMode="decimal"
                        className={cn(
                          "h-8 border-transparent bg-transparent px-1.5 text-right tabular-nums shadow-none focus-visible:border-input focus-visible:bg-background",
                          existing && "text-sky-800 dark:text-sky-300",
                        )}
                        placeholder="—"
                        value={displayValue(id, existing)}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [id]: e.target.value }))
                        }
                        onBlur={() =>
                          commit(row.compte!, row.libelle, row.tva, m.key)
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
            {!visibleAccounts.length ? (
              <tr>
                <td
                  colSpan={1 + months.length}
                  className="px-3 py-6 text-center text-sm text-muted-foreground"
                >
                  Aucune ligne budget pour l’instant — importe Excel ou saisis un montant.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
