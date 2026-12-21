import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { SyncProgressDialog, type SyncStep } from "@/finance/components/daf/SyncProgressDialog";
import { getSocietes } from "@/finance/lib/societes";
import {
  syncErpCacheNow,
  syncStepsFor,
  type SyncMode,
  type SyncProgressEvent,
  type SyncSource,
} from "@/finance/lib/syncErpCache";

function initialSteps(mode: SyncMode, sources?: SyncSource[]): SyncStep[] {
  return syncStepsFor(mode, sources).map((s) => ({ ...s, status: "pending" as const }));
}

function libelleSync(mode: SyncMode, sources?: SyncSource[]): string {
  if (sources) return "Sync sur mesure";
  return mode === "light" ? "Sync rapide" : "Sync complète";
}

export function resolveSyncCodes(selectedSocieteIds: string[], isConsolidated: boolean): string[] {
  const list = getSocietes();
  if (isConsolidated) {
    return list.filter((s) => s.actif).map((s) => s.code);
  }
  return selectedSocieteIds
    .map((id) => list.find((s) => s.id === id)?.code)
    .filter(Boolean) as string[];
}

export function usePennylaneSyncWithProgress() {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<SyncStep[]>(() => initialSteps("light"));
  const [elapsedMs, setElapsedMs] = useState(0);
  const [dialogTitle, setDialogTitle] = useState("Synchronisation Pennylane");
  const modeRef = useRef<SyncMode>("light");
  const sourcesRef = useRef<SyncSource[] | undefined>(undefined);
  const timerRef = useRef<number | null>(null);

  const onProgress = useCallback((event: SyncProgressEvent) => {
    if (event.kind === "societe") {
      modeRef.current = event.mode;
      setDialogTitle(`${libelleSync(event.mode, sourcesRef.current)} · ${event.societeCode}`);
      setSteps(initialSteps(event.mode, sourcesRef.current));
      return;
    }
    setSteps((prev) => {
      const has = prev.some((s) => s.id === event.step);
      if (!has && event.status === "skipped") return prev;
      if (!has) {
        return [
          ...prev,
          {
            id: event.step,
            label: event.step,
            status: event.status,
            detail: event.detail,
          },
        ];
      }
      return prev.map((step) => {
        if (step.id !== event.step) return step;
        const next: SyncStep = { ...step, status: event.status };
        if (event.detail) next.detail = event.detail;
        return next;
      });
    });
  }, []);

  const runSync = useCallback(
    async (codes: string[], opts?: { mode?: SyncMode; sources?: SyncSource[] }) => {
      if (!codes.length) {
        toast.error("Aucune société sélectionnée.");
        return null;
      }
      const mode: SyncMode = opts?.mode ?? "light";
      const sources = opts?.sources;
      const libelle = libelleSync(mode, sources);
      modeRef.current = mode;
      sourcesRef.current = sources;
      setBusy(true);
      setOpen(true);
      setSteps(initialSteps(mode, sources));
      setElapsedMs(0);
      setDialogTitle(
        codes.length === 1 ? `${libelle} · ${codes[0]}` : `${libelle} · ${codes.length} sociétés`,
      );
      const started = Date.now();
      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - started);
      }, 250);

      try {
        const results = await syncErpCacheNow(codes, { onProgress, mode, sources });
        const summary = codes
          .filter((code) => results[code] || !sources)
          .map((code) => {
            if (sources) return code;
            const p = results[code];
            if (!p) return code;
            const fourn = `, ${p.supplierInvoices.length} fourn.`;
            return `${code} (${p.clientInvoices.length} clients${fourn})`;
          })
          .join(" · ");
        toast.success(`${libelle} OK : ${summary}`);
        return results;
      } catch (err) {
        toast.error(`Sync impossible : ${(err as Error).message}`);
        return null;
      } finally {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setElapsedMs(Date.now() - started);
        setBusy(false);
        window.setTimeout(() => setOpen(false), 900);
      }
    },
    [onProgress],
  );

  const dialog = (
    <SyncProgressDialog open={open} title={dialogTitle} steps={steps} elapsedMs={elapsedMs} />
  );

  return { busy, runSync, dialog };
}
