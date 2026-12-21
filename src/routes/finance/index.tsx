import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { AppShell } from "@/finance/components/daf/AppShell";
import { DashboardTableauDeBord } from "@/finance/components/daf/DashboardTableauDeBord";
import { HomeCockpit } from "@/finance/components/daf/HomeCockpit";
import { OnboardingWelcome } from "@/finance/components/daf/OnboardingWelcome";
import { isStoreEmptyForOnboarding } from "@/finance/components/daf/SetupProgress";
import { Button } from "@/components/ui/button";
import {
  resolveSyncCodes,
  usePennylaneSyncWithProgress,
} from "@/finance/hooks/usePennylaneSyncWithProgress";
import { buildBriefing } from "@/finance/lib/briefingBuilder";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { buildChantierRows, topBottomChantiers } from "@/finance/lib/chantiersEngine";
import { buildTableauDeBord } from "@/finance/lib/dashboardTableauDeBord";
import { getDafStoreForCode, useDafStore } from "@/finance/lib/dafStore";
import { buildHealthScore, buildMorningBrief } from "@/finance/lib/morningBrief";
import { useSocietes } from "@/finance/lib/societes";

const ONBOARDING_DISMISS_KEY = "meselec-finance-onboarding-dismissed";

export const Route = createFileRoute("/finance/")({
  component: HomePage,
});

function HomePage() {
  const store = useDafStore();
  const societes = useSocietes();
  const { selectedSocieteIds, selectionLabel, isConsolidated } = useCompanySelection();
  const dashboard = buildTableauDeBord(store);
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const [showDetails, setShowDetails] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(ONBOARDING_DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  const showOnboarding = !dismissed && isStoreEmptyForOnboarding(store);

  const briefing = useMemo(() => buildBriefing(store), [store]);
  const brief = useMemo(() => buildMorningBrief(store), [store]);
  const { topCa, topRetard } = useMemo(() => {
    const rows = buildChantierRows(store);
    return topBottomChantiers(rows, 5);
  }, [store]);
  const healthScores = useMemo(() => {
    return societes
      .filter((s) => s.actif)
      .map((s) => ({
        title: s.code,
        score: buildHealthScore(getDafStoreForCode(s.code)),
      }));
  }, [store, societes]);

  const threshold = store.settings.alertTresoThreshold;
  const cashTone =
    store.bankBalance < threshold ? "bad" : store.bankBalance < threshold * 2 ? "warn" : "good";

  const pageTitle = isConsolidated ? `${selectionLabel} · groupe` : selectionLabel || "Cockpit";

  useEffect(() => {
    const last = store.lastSyncAt ? new Date(store.lastSyncAt).getTime() : 0;
    const stale = !last || Date.now() - last > 4 * 60 * 60 * 1000;
    if (stale && !busy && !showOnboarding) {
      void runSync(resolveSyncCodes(selectedSocieteIds, isConsolidated), { mode: "light" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois à l'ouverture
  }, []);

  async function handleSync() {
    await runSync(resolveSyncCodes(selectedSocieteIds, isConsolidated), { mode: "light" });
  }

  function dismissOnboarding() {
    setDismissed(true);
    try {
      localStorage.setItem(ONBOARDING_DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
  }

  return (
    <AppShell
      title={pageTitle}
      actions={
        <Button variant="outline" size="sm" onClick={handleSync} disabled={busy}>
          <RefreshCw className={busy ? "animate-spin" : undefined} />
          {busy ? "Sync…" : "Sync rapide"}
        </Button>
      }
    >
      {dialog}
      {showOnboarding ? (
        <OnboardingWelcome onDismiss={dismissOnboarding} onSync={handleSync} syncBusy={busy} />
      ) : (
        <div className="space-y-4">
          <HomeCockpit
            cash={store.bankBalance}
            cashTone={cashTone}
            selectionLabel={selectionLabel + (isConsolidated ? " (groupe)" : "")}
            briefing={briefing}
            brief={brief}
            healthScores={healthScores}
            topCa={topCa}
            topRetard={topRetard}
          />

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border/70 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40"
          >
            {showDetails ? (
              <>
                Masquer le détail <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Graphiques <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>

          {showDetails ? <DashboardTableauDeBord key={selectionLabel} data={dashboard} /> : null}
        </div>
      )}
    </AppShell>
  );
}
