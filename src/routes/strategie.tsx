import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  ExternalLink,
  FileDown,
  History,
  Loader2,
  Lock,
  Target,
} from "lucide-react";
import { AppShell } from "@/components/commerce/AppShell";
import { CommerceAuthGate } from "@/components/commerce/CommerceAuthGate";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StratVersionsSheet } from "@/components/strategie/StratVersionsSheet";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { userDisplayName } from "@/lib/userDisplay";
import { cn } from "@/lib/utils";
import { isStratSectionId, stratSectionFromHash } from "@/lib/strategieNav";
import {
  STRAT_PLAN_SRC,
  createStratPlanVersion,
  getStratPlanVersionState,
  isStratPlanState,
  loadStratPlanState,
  needsDailyAutoVersion,
  primeLocalInputs,
  primeModelStorage,
  rememberInputsLocally,
  saveStratPlanState,
  type StratPlanState,
  type StratPlanVersion,
} from "@/lib/stratPlanState";

export const Route = createFileRoute("/strategie")({
  head: () => ({ meta: [{ title: "Stratégie — RMS" }] }),
  component: StrategieRoute,
});

function StrategieRoute() {
  return (
    <CommerceAuthGate>
      <StrategiePage />
    </CommerceAuthGate>
  );
}

type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "error"; message: string };

const timeFmt = (d: Date) => {
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? `à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
    : `le ${d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
};

type BridgeMessage = { source?: string; type?: string; state?: unknown; requested?: boolean };

function StrategiePage() {
  const { user, hasEditorAccess } = useCommerceAuth();
  const canEdit = hasEditorAccess("strategie");
  const userName = user ? userDisplayName(user) || user.email || null : null;
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const hash = useRouterState({ select: (s) => s.location.hash });
  /** Dernière section signalée par le modèle (évite de le refaire défiler en retour). */
  const reportedSection = useRef<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [phase, setPhase] = useState<"loading" | "ready">("loading");
  const [remote, setRemote] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Remonte l'iframe après une restauration ou un import. */
  const [frameKey, setFrameKey] = useState(0);
  const [initialTheme, setInitialTheme] = useState(resolvedTheme);

  /** Dernier état connu du modèle (pour figer une version ou exporter). */
  const currentState = useRef<StratPlanState | null>(null);
  const stateWaiters = useRef<Array<(s: StratPlanState | null) => void>>([]);

  // 1. Charger l'état serveur et préparer le stockage du modèle avant de l'afficher.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await loadStratPlanState();
      if (cancelled) return;
      if (res.remote) {
        setRemote(true);
        if (res.row.state) {
          currentState.current = res.row.state;
          primeModelStorage(res.row.state);
        } else {
          primeLocalInputs();
        }
        if (res.row.updatedAt) {
          setLastSavedAt(res.row.updatedAt);
          setStatus({ kind: "saved", at: res.row.updatedAt });
        }
      } else {
        setRemote(false);
        primeLocalInputs();
      }
      setPhase("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Enregistrement automatique (une seule écriture à la fois, la plus récente gagne).
  const pending = useRef<StratPlanState | null>(null);
  const saving = useRef(false);
  const autoVersionChecked = useRef(false);
  const flush = useCallback(async () => {
    if (saving.current || !pending.current) return;
    const state = pending.current;
    pending.current = null;
    saving.current = true;
    setStatus({ kind: "saving" });
    try {
      // Copie automatique quotidienne de l'état d'avant la première modification du jour.
      if (!autoVersionChecked.current) {
        autoVersionChecked.current = true;
        const before = currentState.current;
        if (before && (await needsDailyAutoVersion())) {
          await createStratPlanVersion({
            label: `Copie du ${new Date().toLocaleDateString("fr-FR")}`,
            kind: "auto",
            state: before,
            userId: user?.id ?? null,
            userName,
          });
        }
      }
      const at = await saveStratPlanState(state, user?.id ?? null);
      currentState.current = state;
      setLastSavedAt(at);
      setStatus({ kind: "saved", at });
    } catch (e) {
      setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      saving.current = false;
      if (pending.current) void flush();
    }
  }, [user?.id, userName]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as BridgeMessage | null;
      if (!data || data.source !== "rms-strat") return;
      if (data.type === "ready") {
        const win = iframeRef.current?.contentWindow;
        win?.postMessage(
          { source: "rms-app", type: "theme", theme: resolvedTheme },
          window.location.origin,
        );
        const id = stratSectionFromHash(window.location.hash);
        if (window.location.hash) {
          reportedSection.current = id;
          win?.postMessage(
            { source: "rms-app", type: "goto", id, instant: true },
            window.location.origin,
          );
        }
        return;
      }
      if (data.type === "section") {
        const id = (data as { id?: unknown }).id;
        if (!isStratSectionId(id) || id === reportedSection.current) return;
        reportedSection.current = id;
        void navigate({ to: "/strategie", hash: id, replace: true, resetScroll: false });
        return;
      }
      if (data.type !== "state" || !isStratPlanState(data.state)) return;
      const state = data.state;
      if (data.requested) {
        const waiters = stateWaiters.current;
        stateWaiters.current = [];
        waiters.forEach((w) => w(state));
        if (!currentState.current) currentState.current = state;
        return;
      }
      rememberInputsLocally(state);
      if (!remote || !canEdit) {
        currentState.current = state;
        return;
      }
      pending.current = state;
      void flush();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [remote, canEdit, flush, resolvedTheme, navigate]);

  // Sous-menu du panneau de gauche : faire défiler le modèle jusqu'à la section choisie.
  useEffect(() => {
    if (!hash) return;
    const id = stratSectionFromHash(hash);
    if (id === reportedSection.current) return;
    reportedSection.current = id;
    iframeRef.current?.contentWindow?.postMessage(
      { source: "rms-app", type: "goto", id },
      window.location.origin,
    );
  }, [hash]);

  // 3. Suivre le thème de l'appli.
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { source: "rms-app", type: "theme", theme: resolvedTheme },
      window.location.origin,
    );
  }, [resolvedTheme]);

  /** État courant demandé au modèle (inclut les saisies pas encore enregistrées). */
  const getCurrentState = useCallback(async (): Promise<StratPlanState | null> => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return currentState.current;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(currentState.current), 1500);
      stateWaiters.current.push((s) => {
        window.clearTimeout(timer);
        resolve(s);
      });
      win.postMessage({ source: "rms-app", type: "request" }, window.location.origin);
    });
  }, []);

  const replaceState = useCallback(
    async (next: StratPlanState, backupLabel: string) => {
      const before = await getCurrentState();
      if (remote) {
        if (before) {
          await createStratPlanVersion({
            label: backupLabel,
            kind: "restore",
            state: before,
            userId: user?.id ?? null,
            userName,
          });
        }
        const at = await saveStratPlanState(next, user?.id ?? null);
        setLastSavedAt(at);
        setStatus({ kind: "saved", at });
      }
      pending.current = null;
      currentState.current = next;
      primeModelStorage(next);
      rememberInputsLocally(next);
      setInitialTheme(resolvedTheme);
      setFrameKey((k) => k + 1);
    },
    [getCurrentState, remote, user?.id, userName, resolvedTheme],
  );

  const onCreateVersion = useCallback(
    async (label: string) => {
      const state = await getCurrentState();
      if (!state) throw new Error("Plan pas encore chargé.");
      await createStratPlanVersion({
        label,
        kind: "manual",
        state,
        userId: user?.id ?? null,
        userName,
      });
    },
    [getCurrentState, user?.id, userName],
  );

  const onRestoreVersion = useCallback(
    async (v: StratPlanVersion) => {
      const state = await getStratPlanVersionState(v.id);
      await replaceState(state, `Avant restauration de « ${v.label} »`);
    },
    [replaceState],
  );

  const onImportState = useCallback(
    async (state: StratPlanState, fileName: string) => {
      await replaceState(state, `Avant import de ${fileName}`);
    },
    [replaceState],
  );

  const statusChip = (() => {
    const base =
      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap";
    if (phase === "loading") return null;
    if (!remote) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className={cn(
                base,
                "border-amber-300/60 bg-amber-500/10 text-amber-700 dark:text-amber-300",
              )}
            >
              <CloudOff className="h-3.5 w-3.5" />
              Sur cet appareil
            </span>
          </TooltipTrigger>
          <TooltipContent>La sauvegarde partagée n'est pas encore active.</TooltipContent>
        </Tooltip>
      );
    }
    if (!canEdit) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={cn(base, "text-muted-foreground")}>
              <Lock className="h-3.5 w-3.5" />
              Lecture seule
            </span>
          </TooltipTrigger>
          <TooltipContent>
            Vous pouvez tester des hypothèses ; elles ne sont pas enregistrées.
          </TooltipContent>
        </Tooltip>
      );
    }
    if (status.kind === "saving") {
      return (
        <span className={cn(base, "text-muted-foreground")}>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Enregistrement…
        </span>
      );
    }
    if (status.kind === "error") {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={cn(base, "border-destructive/40 bg-destructive/10 text-destructive")}>
              <CloudOff className="h-3.5 w-3.5" />
              Non enregistré
            </span>
          </TooltipTrigger>
          <TooltipContent>{status.message}</TooltipContent>
        </Tooltip>
      );
    }
    return (
      <span
        className={cn(
          base,
          "border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-subtle)] text-[color:var(--color-primary-active)] dark:text-[color:var(--color-primary)]",
        )}
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        {status.kind === "saved" ? `Enregistré ${timeFmt(status.at)}` : "Sauvegarde auto"}
      </span>
    );
  })();

  return (
    <AppShell
      title="Stratégie"
      subtitle="Plan 2026-2032"
      titleIcon={Target}
      flush
      contentClassName="flex flex-col overflow-hidden"
      actions={
        <div className="flex items-center gap-2">
          {statusChip}
          <Button variant="outline" size="sm" className="h-8" onClick={() => setHistoryOpen(true)}>
            <History className="mr-1.5 h-3.5 w-3.5" />
            Versions
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label="Exporter en PDF"
                onClick={() =>
                  iframeRef.current?.contentWindow?.postMessage(
                    { source: "rms-app", type: "print" },
                    window.location.origin,
                  )
                }
              >
                <FileDown className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Exporter en PDF</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8" asChild>
                <a
                  href={`${STRAT_PLAN_SRC}?theme=${resolvedTheme}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Ouvrir en plein écran"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Plein écran</TooltipContent>
          </Tooltip>
        </div>
      }
    >
      {phase === "loading" ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Chargement du plan…
        </div>
      ) : (
        <iframe
          key={frameKey}
          ref={iframeRef}
          title="Plan 2026-2032"
          src={`${STRAT_PLAN_SRC}?theme=${initialTheme}`}
          className="min-h-0 w-full flex-1 border-0 bg-background"
        />
      )}

      <StratVersionsSheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        remote={remote}
        canEdit={canEdit}
        lastSavedAt={lastSavedAt}
        getCurrentState={getCurrentState}
        onCreateVersion={onCreateVersion}
        onRestoreVersion={onRestoreVersion}
        onImportState={onImportState}
      />
    </AppShell>
  );
}
