import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { ensureDailyPennylaneSync } from "@/finance/lib/syncErpCache";

function isMissingPennylaneKeyError(err: unknown): boolean {
  return /Clé Pennylane manquante/i.test((err as Error)?.message || "");
}

/**
 * Au chargement de l'app authentifiée : sync Pennylane si pas encore faite aujourd'hui (Paris).
 * Pas de toast pour les clés API absentes (sociétés non configurées).
 */
export function useDailyPennylaneSync() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void (async () => {
      try {
        const result = await ensureDailyPennylaneSync();
        if (!result.skipped && result.synced.length) {
          toast.success(`Sync rapide quotidienne : ${result.synced.join(", ")}`);
        }
      } catch (err) {
        if (isMissingPennylaneKeyError(err)) return;
        toast.error(`Sync quotidienne impossible : ${(err as Error).message}`);
      }
    })();
  }, []);
}
