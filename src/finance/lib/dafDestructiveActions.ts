import { toast } from "sonner";
import { getDafStoreForCode, setDafStore } from "@/finance/lib/dafStore";
import type { DafStore } from "@/finance/lib/dafTypes";
import { getWriteSocieteCode } from "@/finance/lib/dafWriteTarget";
import { getPennylaneApiKeys, replacePennylaneApiKeys } from "@/finance/lib/pennylaneKeys";
import { getSocietes, replaceSocietes, type DafSociete } from "@/finance/lib/societes";

export type DafExportPayload = {
  version: 1;
  exportedAt: string;
  writeSocieteCode: string;
  societes: DafSociete[];
  pennylaneApiKeys?: Record<string, string>;
  store: DafStore;
};

export function downloadDafStoreJson(filenamePrefix = "rmsfin-backup") {
  const code = getWriteSocieteCode();
  const store = getDafStoreForCode(code);
  const payload: DafExportPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    writeSocieteCode: code,
    societes: getSocietes(),
    pennylaneApiKeys: getPennylaneApiKeys(),
    store,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  a.href = url;
  a.download = `${filenamePrefix}-${code}-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Importe un backup JSON (store + optionnellement sociétés / clés). */
export function importDafStoreJson(raw: unknown): { code: string } {
  if (!raw || typeof raw !== "object") {
    throw new Error("Fichier JSON invalide.");
  }
  const payload = raw as Partial<DafExportPayload> & { store?: DafStore };
  const store = payload.store;
  if (!store || typeof store !== "object" || !("settings" in store)) {
    throw new Error("Le JSON ne contient pas de store RMSFin valide.");
  }
  tryRestoreSocietesFromExport(raw);
  const code =
    typeof payload.writeSocieteCode === "string" && payload.writeSocieteCode
      ? payload.writeSocieteCode
      : getWriteSocieteCode();
  setDafStore(() => store);
  return { code };
}

/** Restore societes registry from an export payload when present (store import stays manual). */
export function tryRestoreSocietesFromExport(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const payload = raw as Partial<DafExportPayload>;
  if (!Array.isArray(payload.societes) || payload.societes.length === 0) return false;
  try {
    replaceSocietes(payload.societes as DafSociete[]);
    if (payload.pennylaneApiKeys && typeof payload.pennylaneApiKeys === "object") {
      replacePennylaneApiKeys(payload.pennylaneApiKeys);
    }
    return true;
  } catch {
    return false;
  }
}

export function describeStoreForReset(store: DafStore): string {
  return [
    `${store.clientInvoices.length} factures clients`,
    `${store.supplierInvoices.length} factures fournisseurs`,
    `${store.payrollLines.length} salariés`,
    `${store.recurringPayments.length} prélèvements`,
    `${store.ccaForecast.length} lignes CCA`,
    `${store.forecastOpex.length} postes forecast`,
  ].join(", ");
}

/** Soft-delete with 8s undo toast. */
export function removeWithUndo<T>(
  label: string,
  getList: (store: DafStore) => T[],
  setList: (store: DafStore, next: T[]) => DafStore,
  predicate: (item: T) => boolean,
) {
  const snapshot = getDafStoreForCode(getWriteSocieteCode());
  const list = getList(snapshot);
  const removed = list.find(predicate);
  if (!removed) return;

  setDafStore((s) =>
    setList(
      s,
      getList(s).filter((item) => !predicate(item)),
    ),
  );

  toast(`${label} supprimé`, {
    duration: 8000,
    action: {
      label: "Annuler",
      onClick: () => {
        setDafStore((s) => {
          const current = getList(s);
          if (current.some(predicate)) return s;
          return setList(s, [...current, removed]);
        });
      },
    },
  });
}
