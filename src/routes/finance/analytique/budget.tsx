import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PnLBudgetGrid } from "@/finance/components/daf/PnLBudgetGrid";
import { BudgetForecastEditor } from "@/finance/components/treso/BudgetForecastEditor";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { FORECAST_MANUELS_OCT_NOV } from "@/finance/data/forecastManuelsOctNov.generated";
import { PNL_FORECAST_NOV_DEC } from "@/finance/data/pnlForecastNovDec.generated";
import { mergePnlForecastOverrides } from "@/finance/lib/budgetPersist";
import { isoToday } from "@/finance/lib/treso/dates";
import {
  deleteManuel,
  getTresoEntite,
  mergeForecastManuels,
  saveManuel,
  useTresoRevision,
} from "@/finance/lib/treso/tresoStore";
import { cn } from "@/lib/utils";

type BudgetSearch = { tab?: "pnl" | "treso" };

export const Route = createFileRoute("/finance/analytique/budget")({
  validateSearch: (search: Record<string, unknown>): BudgetSearch => ({
    tab: search["tab"] === "treso" ? "treso" : "pnl",
  }),
  component: AnalytiqueBudgetPage,
});

function AnalytiqueBudgetPage() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate();
  const { societes, selectedSocieteIds, primarySociete } = useCompanySelection();
  useTresoRevision();
  const societeCode =
    societes.find((s) => selectedSocieteIds.includes(s.id))?.code ??
    primarySociete?.code ??
    "MESELEC";
  const today = isoToday();
  const manuels = getTresoEntite(societeCode).manuels;
  const autoPnlImportDone = useRef(false);
  const autoTresoImportDone = useRef(false);
  const [enteteSlot, setEnteteSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const maj = () => setEnteteSlot(mq.matches ? document.getElementById("daf-header-slot") : null);
    maj();
    mq.addEventListener("change", maj);
    return () => mq.removeEventListener("change", maj);
  }, []);

  useEffect(() => {
    if (tab !== "pnl" || autoPnlImportDone.current) return;
    autoPnlImportDone.current = true;
    mergePnlForecastOverrides(PNL_FORECAST_NOV_DEC, { societeCode });
  }, [tab, societeCode]);

  useEffect(() => {
    if (tab !== "treso" || autoTresoImportDone.current) return;
    autoTresoImportDone.current = true;
    mergeForecastManuels(FORECAST_MANUELS_OCT_NOV);
  }, [tab]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tab === "treso" && enteteSlot
        ? createPortal(
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Analyses
              </p>
              <h1 className="truncate text-lg font-semibold leading-none tracking-tight">Budget</h1>
            </div>,
            enteteSlot,
          )
        : null}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/60 bg-background px-1 pb-2 pt-1 sm:px-2">
        <Link
          to="/finance/analytique/budget"
          search={{ tab: "pnl" }}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
            tab === "pnl"
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          P&L
        </Link>
        <Link
          to="/finance/analytique/budget"
          search={{ tab: "treso" }}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
            tab === "treso"
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          Tréso Forecast
        </Link>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "pnl" ? (
          <div className="h-full min-h-[calc(100dvh-10rem)]">
            <PnLBudgetGrid />
          </div>
        ) : (
          <div className="px-3 py-3 sm:px-4">
            <BudgetForecastEditor
              societeCode={societeCode}
              manuels={manuels}
              today={today}
              onSave={(m) => saveManuel(m)}
              onDelete={(id) => deleteManuel(societeCode, id)}
              onOpenGrille={() =>
                navigate({ to: "/finance/tresorerie", search: { vue: "grille" } })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
