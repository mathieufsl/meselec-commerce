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
  RotateCcw,
  Target,
  Undo2,
} from "lucide-react";
import { AppShell } from "@/components/commerce/AppShell";
import { CommerceAuthGate } from "@/components/commerce/CommerceAuthGate";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StratVersionsSheet } from "@/components/strategie/StratVersionsSheet";
import { StratVersionSwitcher } from "@/components/strategie/StratVersionSwitcher";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { userDisplayName } from "@/lib/userDisplay";
import { cn } from "@/lib/utils";
import { isStratSectionId, stratSectionFromHash } from "@/lib/strategieNav";
import {
  STRAT_PLAN_ID,
  STRAT_PLAN_SRC,
  createStratPlanBranch,
  deleteStratPlanBranch,
  getStoredBranchId,
  listStratPlanBranches,
  renameStratPlanBranch,
  setOfficialStratPlanBranch,
  storeBranchId,
  type StratPlanBranch,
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
  head: () => ({ meta: [{ title: "Stratégie · RMS" }] }),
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
  /** Version enregistrée affichée en consultation (null = version de travail). */
  const [viewing, setViewing] = useState<StratPlanVersion | null>(null);
  const viewingRef = useRef<StratPlanVersion | null>(null);
  /** Version de travail mise de côté pendant la consultation d'une autre version. */
  const workingState = useRef<StratPlanState | null>(null);
  const [confirmRestoreViewed, setConfirmRestoreViewed] = useState(false);
  /** Versions de travail (lignes de strat_plan_states) et celle ouverte. */
  const [branches, setBranches] = useState<StratPlanBranch[]>([]);
  const [branchId, setBranchId] = useState<string>(STRAT_PLAN_ID);
  const branchIdRef = useRef<string>(STRAT_PLAN_ID);

  /** Dernier état connu du modèle (pour figer une version ou exporter). */
  const currentState = useRef<StratPlanState | null>(null);
  const stateWaiters = useRef<Array<(s: StratPlanState | null) => void>>([]);

  // 1. Charger l'état serveur et préparer le stockage du modèle avant de l'afficher.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Version de travail : celle choisie sur cet appareil, sinon l'officielle.
      let list: StratPlanBranch[] = [];
      try {
        list = await listStratPlanBranches();
      } catch {
        list = [];
      }
      const stored = getStoredBranchId();
      const pick =
        list.find((b) => b.id === stored) ?? list.find((b) => b.isOfficial) ?? list[0] ?? null;
      const res = await loadStratPlanState(pick?.id);
      if (cancelled) return;
      setBranches(list);
      if (pick) {
        branchIdRef.current = pick.id;
        setBranchId(pick.id);
      }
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
  /** Saisie à enregistrer, avec la version de travail à laquelle elle appartient. */
  const pending = useRef<{ state: StratPlanState; planId: string } | null>(null);
  const saving = useRef(false);
  const savingDone = useRef<Promise<void>>(Promise.resolve());
  const autoVersionChecked = useRef(new Set<string>());
  const flush = useCallback(async () => {
    if (saving.current || !pending.current) return;
    const { state, planId } = pending.current;
    pending.current = null;
    saving.current = true;
    setStatus({ kind: "saving" });
    let done: () => void = () => {};
    savingDone.current = new Promise((r) => (done = r));
    try {
      // Copie automatique quotidienne de l'état d'avant la première modification du jour.
      if (!autoVersionChecked.current.has(planId)) {
        autoVersionChecked.current.add(planId);
        const before = currentState.current;
        if (before && (await needsDailyAutoVersion(planId))) {
          await createStratPlanVersion({
            label: `Copie du ${new Date().toLocaleDateString("fr-FR")}`,
            kind: "auto",
            state: before,
            userId: user?.id ?? null,
            userName,
            planId,
          });
        }
      }
      const at = await saveStratPlanState(state, user?.id ?? null, planId);
      if (planId === branchIdRef.current) {
        currentState.current = state;
        setLastSavedAt(at);
        setStatus({ kind: "saved", at });
        setBranches((list) => list.map((b) => (b.id === planId ? { ...b, updatedAt: at } : b)));
      }
    } catch (e) {
      setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      saving.current = false;
      done();
      if (pending.current) void flush();
    }
  }, [user?.id, userName]);

  /** Attendre que toutes les saisies en cours soient enregistrées. */
  const flushAll = useCallback(async () => {
    for (let i = 0; i < 5 && (saving.current || pending.current); i += 1) {
      await savingDone.current;
      if (pending.current && !saving.current) await flush();
    }
  }, [flush]);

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
        if (!currentState.current && !viewingRef.current) currentState.current = state;
        return;
      }
      // Consultation d'une ancienne version : les essais ne sont jamais enregistrés.
      if (viewingRef.current) return;
      rememberInputsLocally(state);
      if (!remote || !canEdit) {
        currentState.current = state;
        return;
      }
      pending.current = { state, planId: branchIdRef.current };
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
      // En consultation, la copie de sécurité est la version de travail mise de côté.
      const before = viewingRef.current
        ? (workingState.current ?? currentState.current)
        : await getCurrentState();
      if (remote) {
        if (before) {
          await createStratPlanVersion({
            label: backupLabel,
            kind: "restore",
            state: before,
            userId: user?.id ?? null,
            userName,
            planId: branchIdRef.current,
          });
        }
        const at = await saveStratPlanState(next, user?.id ?? null, branchIdRef.current);
        setLastSavedAt(at);
        setStatus({ kind: "saved", at });
      }
      pending.current = null;
      currentState.current = next;
      workingState.current = null;
      viewingRef.current = null;
      setViewing(null);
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
        planId: branchIdRef.current,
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

  /** Afficher une version enregistrée, sans toucher à la version de travail. */
  const onViewVersion = useCallback(
    async (v: StratPlanVersion) => {
      if (viewingRef.current?.id === v.id) return;
      try {
        const state = await getStratPlanVersionState(v.id);
        if (!viewingRef.current) {
          // Mettre de côté la version de travail (saisies en attente comprises).
          workingState.current = (await getCurrentState()) ?? currentState.current;
          await flushAll();
        }
        viewingRef.current = v;
        setViewing(v);
        primeModelStorage(state);
        setInitialTheme(resolvedTheme);
        setFrameKey((k) => k + 1);
        setHistoryOpen(false);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
      }
    },
    [getCurrentState, flushAll, resolvedTheme],
  );

  // --- Versions de travail -------------------------------------------------

  const refreshBranches = useCallback(async () => {
    try {
      setBranches(await listStratPlanBranches());
    } catch {
      // liste inchangée
    }
  }, []);

  /** Ouvrir une version de travail (les saisies de la précédente sont enregistrées avant). */
  const openBranch = useCallback(
    async (id: string, knownState?: StratPlanState) => {
      await flushAll();
      let state = knownState ?? null;
      let updatedAt: Date | null = null;
      if (!state) {
        const res = await loadStratPlanState(id);
        if (!res.remote) throw new Error(res.reason);
        state = res.row.state;
        updatedAt = res.row.updatedAt;
      }
      branchIdRef.current = id;
      setBranchId(id);
      storeBranchId(id);
      viewingRef.current = null;
      setViewing(null);
      workingState.current = null;
      currentState.current = state;
      setLastSavedAt(updatedAt);
      setStatus(updatedAt ? { kind: "saved", at: updatedAt } : { kind: "idle" });
      if (state) {
        primeModelStorage(state);
        rememberInputsLocally(state);
      }
      setInitialTheme(resolvedTheme);
      setFrameKey((k) => k + 1);
    },
    [flushAll, resolvedTheme],
  );

  const onSelectBranch = useCallback(
    (b: StratPlanBranch) => {
      if (b.id === branchIdRef.current && !viewingRef.current) return;
      if (b.id === branchIdRef.current) {
        onViewWorkingRef.current();
        return;
      }
      void openBranch(b.id).catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : String(e)),
      );
    },
    [openBranch],
  );

  const onCreateBranch = useCallback(
    async (label: string) => {
      const state = await getCurrentState();
      if (!state) throw new Error("Plan pas encore chargé.");
      const b = await createStratPlanBranch({
        label,
        state,
        userId: user?.id ?? null,
        userName,
      });
      setBranches((list) => [...list, b]);
      await openBranch(b.id, state);
      setLastSavedAt(b.updatedAt);
      if (b.updatedAt) setStatus({ kind: "saved", at: b.updatedAt });
      toast.success(`« ${label} » créée : vos modifications y sont enregistrées`);
    },
    [getCurrentState, user?.id, userName, openBranch],
  );

  const onRenameBranch = useCallback(
    async (label: string) => {
      await renameStratPlanBranch(branchIdRef.current, label);
      await refreshBranches();
    },
    [refreshBranches],
  );

  const onDeleteBranch = useCallback(async () => {
    const id = branchIdRef.current;
    const official = branches.find((b) => b.isOfficial);
    if (!official || official.id === id)
      throw new Error("La version officielle ne se supprime pas.");
    pending.current = null;
    await flushAll();
    await deleteStratPlanBranch(id);
    await openBranch(official.id);
    await refreshBranches();
    toast.success("Version supprimée");
  }, [branches, flushAll, openBranch, refreshBranches]);

  const onMakeOfficial = useCallback(async () => {
    await flushAll();
    await setOfficialStratPlanBranch(branchIdRef.current);
    await refreshBranches();
    toast.success("C'est maintenant la version officielle");
  }, [flushAll, refreshBranches]);

  /** Revenir à la version de travail. */
  const onViewWorkingRef = useRef<() => void>(() => {});
  const onViewWorking = useCallback(() => {
    if (!viewingRef.current) return;
    const state = workingState.current ?? currentState.current;
    viewingRef.current = null;
    setViewing(null);
    workingState.current = null;
    if (state) {
      primeModelStorage(state);
      rememberInputsLocally(state);
    }
    setInitialTheme(resolvedTheme);
    setFrameKey((k) => k + 1);
  }, [resolvedTheme]);
  onViewWorkingRef.current = onViewWorking;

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
          {viewing ? null : statusChip}
          {remote && branches.length ? (
            <StratVersionSwitcher
              branches={branches}
              activeId={branchId}
              viewing={viewing}
              canEdit={canEdit}
              onOpen={() => void refreshBranches()}
              onSelect={onSelectBranch}
              onCreate={onCreateBranch}
              onRename={onRenameBranch}
              onDelete={onDeleteBranch}
              onMakeOfficial={onMakeOfficial}
              onHistory={() => setHistoryOpen(true)}
            />
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => setHistoryOpen(true)}
            >
              <History className="mr-1.5 h-3.5 w-3.5" />
              Versions
            </Button>
          )}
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
        <>
          {viewing ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-300/60 bg-amber-500/10 px-4 py-2.5 text-sm">
              <p className="min-w-0 flex-1 text-amber-900 dark:text-amber-100">
                Vous consultez <span className="font-semibold">« {viewing.label} »</span> du{" "}
                {viewing.createdAt.toLocaleString("fr-FR", {
                  day: "2-digit",
                  month: "long",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                . Vos essais sur cette version ne sont pas enregistrés.
              </p>
              <div className="flex gap-2">
                {canEdit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 bg-background"
                    onClick={() => setConfirmRestoreViewed(true)}
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    En faire la version de travail
                  </Button>
                ) : null}
                <Button size="sm" className="h-8" onClick={onViewWorking}>
                  <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                  Revenir à la version de travail
                </Button>
              </div>
            </div>
          ) : null}
          <iframe
            key={frameKey}
            ref={iframeRef}
            title="Plan 2026-2032"
            allow="fullscreen"
            allowFullScreen
            src={`${STRAT_PLAN_SRC}?theme=${initialTheme}`}
            className="min-h-0 w-full flex-1 border-0 bg-background"
          />
        </>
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
        onViewVersion={(v) => void onViewVersion(v)}
        viewingId={viewing?.id ?? null}
        planId={branchId}
        planLabel={branches.find((b) => b.id === branchId)?.label ?? "Version officielle"}
      />

      <AlertDialog open={confirmRestoreViewed} onOpenChange={setConfirmRestoreViewed}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Faire de « {viewing?.label} » la version de travail ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              La version de travail actuelle est d'abord copiée dans l'historique (« Avant
              restauration »), vous pourrez donc y revenir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const v = viewing;
                if (!v) return;
                void onRestoreVersion(v)
                  .then(() => toast.success(`« ${v.label} » est la version de travail`))
                  .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)));
              }}
            >
              Confirmer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
