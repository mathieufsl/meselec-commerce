import { useSyncExternalStore } from "react";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { consolidateDafStores } from "@/finance/lib/consolidateDaf";
import { defaultStore, defaultStoreForCode, type DafStore } from "@/finance/lib/dafTypes";
import { DAF_SOCIETE_BY_ID } from "@/finance/lib/societes";

const KEY_PREFIX = "meselec-finance-daf-store-v6-";
const LEGACY_KEY_PREFIXES = [
  "meselec-finance-daf-store-v5-",
  "meselec-finance-daf-store-v4-",
] as const;
const LEGACY_KEYS = [
  "meselec-finance-daf-store-v4",
  "meselec-finance-daf-store-v4-MESELEC",
] as const;

import { getWriteSocieteCode } from "@/finance/lib/dafWriteTarget";

const storesByCode = new Map<string, DafStore>();
const listeners = new Set<() => void>();
let storeRevision = 0;
let consolidatedCache: { key: string; store: DafStore } | null = null;

function selectionCacheKey(selectedSocieteIds: string[]): string {
  return [...selectedSocieteIds].sort().join(",") + `|r${storeRevision}`;
}

function getSelectionStoreSnapshot(selectedSocieteIds: string[]): DafStore {
  if (selectedSocieteIds.length === 1) {
    const code = DAF_SOCIETE_BY_ID[selectedSocieteIds[0]!]?.code ?? "MESELEC";
    return ensureLoaded(code);
  }

  const key = selectionCacheKey(selectedSocieteIds);
  if (consolidatedCache?.key === key) return consolidatedCache.store;

  const slices = selectedSocieteIds.map((id) => {
    const code = DAF_SOCIETE_BY_ID[id]?.code ?? "MESELEC";
    return { societeId: id, store: ensureLoaded(code) };
  });
  const store = consolidateDafStores(slices);
  consolidatedCache = { key, store };
  return store;
}

function storageKey(code: string) {
  return `${KEY_PREFIX}${code}`;
}

function loadForCode(code: string): DafStore {
  if (typeof window === "undefined") return defaultStoreForCode(code);
  try {
    const raw = localStorage.getItem(storageKey(code));
    if (!raw) {
      for (const prefix of LEGACY_KEY_PREFIXES) {
        const legacy = localStorage.getItem(`${prefix}${code}`);
        if (legacy) {
          const migrated =
            code === "MESELEC"
              ? mergePartial(JSON.parse(legacy) as Partial<DafStore>, code)
              : defaultStoreForCode(code);
          localStorage.setItem(storageKey(code), JSON.stringify(migrated));
          localStorage.removeItem(`${prefix}${code}`);
          return migrated;
        }
      }
      if (code === "MESELEC") {
        for (const legacyKey of LEGACY_KEYS) {
          const legacy = localStorage.getItem(legacyKey);
          if (legacy) {
            const migrated = mergePartial(JSON.parse(legacy) as Partial<DafStore>, code);
            localStorage.setItem(storageKey(code), JSON.stringify(migrated));
            localStorage.removeItem(legacyKey);
            return migrated;
          }
        }
      }
      return defaultStoreForCode(code);
    }
    return mergePartial(JSON.parse(raw) as Partial<DafStore>, code);
  } catch {
    return defaultStoreForCode(code);
  }
}

function mergePartial(parsed: Partial<DafStore>, code: string): DafStore {
  const base = defaultStoreForCode(code);

  // Ancien bug : toutes les sociétés avaient reçu le seed Excel MESELEC.
  if (
    code !== "MESELEC" &&
    ((parsed.clientInvoices?.length ?? 0) >= 40 || parsed.dashboardSnapshot?.kpis?.ca6m === 140_473)
  ) {
    return base;
  }

  const stalePostes =
    code === "MESELEC" &&
    ((parsed.clientInvoices?.length ?? 0) < 10 ||
      (!parsed.payrollSuiviSyncedAt && (parsed.payrollLines?.length ?? 0) < 10));
  return {
    ...base,
    ...parsed,
    settings: { ...base.settings, ...parsed.settings },
    payrollAssumptions: { ...base.payrollAssumptions, ...parsed.payrollAssumptions },
    pnlForecastOverrides: parsed.pnlForecastOverrides ?? {},
    pnlCustomLines: parsed.pnlCustomLines ?? base.pnlCustomLines ?? [],
    trialBalanceRowsByMonth: parsed.trialBalanceRowsByMonth ?? base.trialBalanceRowsByMonth,
    trialBalanceByMonth: parsed.trialBalanceByMonth ?? base.trialBalanceByMonth,
    dashboardSnapshot: parsed.dashboardSnapshot ?? base.dashboardSnapshot,
    clientKpis: parsed.clientKpis ?? base.clientKpis,
    clientInvoices: stalePostes
      ? base.clientInvoices
      : (parsed.clientInvoices ?? base.clientInvoices),
    supplierInvoices: stalePostes
      ? base.supplierInvoices
      : (parsed.supplierInvoices ?? base.supplierInvoices),
    recurringPayments: stalePostes
      ? base.recurringPayments
      : (parsed.recurringPayments ?? base.recurringPayments),
    payrollLines: stalePostes ? base.payrollLines : (parsed.payrollLines ?? base.payrollLines),
    ccaForecast: stalePostes ? base.ccaForecast : (parsed.ccaForecast ?? base.ccaForecast),
    socialDisbursements: parsed.socialDisbursements ?? base.socialDisbursements,
    socialDebt: parsed.socialDebt ?? base.socialDebt,
    socialDebtDateLabel: parsed.socialDebtDateLabel ?? base.socialDebtDateLabel,
    clientTerms: parsed.clientTerms ?? base.clientTerms,
    tresoOpeningUsePennylane: parsed.tresoOpeningUsePennylane ?? base.tresoOpeningUsePennylane,
    forecastOpex: parsed.forecastOpex ?? base.forecastOpex,
    costKillingLevers: parsed.costKillingLevers ?? base.costKillingLevers,
    pnlBudgetLines: parsed.pnlBudgetLines ?? base.pnlBudgetLines,
    tresoFrozenRef: parsed.tresoFrozenRef ?? base.tresoFrozenRef,
    tresoOpeningBalance: parsed.tresoOpeningBalance ?? base.tresoOpeningBalance,
    bankBalance: parsed.bankBalance ?? base.bankBalance,
    bankTransactions: parsed.bankTransactions ?? base.bankTransactions ?? [],
    projectedCaSnapshot: parsed.projectedCaSnapshot ?? base.projectedCaSnapshot,
    bfrHistory: parsed.bfrHistory ?? base.bfrHistory,
    intercoRelations: parsed.intercoRelations ?? base.intercoRelations,
    lastFullSyncAt: parsed.lastFullSyncAt ?? base.lastFullSyncAt,
  };
}

/** Normalise une sauvegarde externe avant de la réinjecter dans le store local. */
export function normalizeDafStoreSnapshot(snapshot: Partial<DafStore>, code: string): DafStore {
  return mergePartial(snapshot, code);
}

function storeNeedsNormalize(store: DafStore): boolean {
  return (
    !store.clientKpis ||
    !Array.isArray(store.socialDebt) ||
    !Array.isArray(store.socialDisbursements) ||
    !Array.isArray(store.tresoFrozenRef) ||
    !Array.isArray(store.clientTerms) ||
    !Array.isArray(store.forecastOpex) ||
    !Array.isArray(store.bankTransactions) ||
    !Array.isArray(store.bfrHistory) ||
    !Array.isArray(store.intercoRelations) ||
    !Array.isArray(store.pnlCustomLines) ||
    store.settings?.alertBfrThreshold == null ||
    !store.settings?.fiscalYearStart
  );
}

function ensureLoaded(code: string): DafStore {
  if (!storesByCode.has(code)) {
    storesByCode.set(code, loadForCode(code));
  }
  const current = storesByCode.get(code)!;
  if (storeNeedsNormalize(current)) {
    const fixed = mergePartial(current, code);
    storesByCode.set(code, fixed);
    return fixed;
  }
  return current;
}

const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();

function persistCodeNow(code: string) {
  if (typeof window === "undefined") return;
  const store = storesByCode.get(code);
  if (!store) return;
  localStorage.setItem(storageKey(code), JSON.stringify(store));
  lastLocalSaveAt = new Date().toISOString();
  try {
    const raw = localStorage.getItem("meselec-finance-daf-cloud-meta-v1");
    const meta = raw
      ? (JSON.parse(raw) as Record<string, { updatedAt?: string; localUpdatedAt?: string }>)
      : {};
    meta[code] = { ...(meta[code] ?? {}), localUpdatedAt: lastLocalSaveAt };
    localStorage.setItem("meselec-finance-daf-cloud-meta-v1", JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

/** Persistance locale différée : évite de bloquer l'UI sur un gros JSON.stringify à chaque sync. */
function persistCode(code: string) {
  if (typeof window === "undefined") return;
  const prev = persistTimers.get(code);
  if (prev) clearTimeout(prev);
  persistTimers.set(
    code,
    setTimeout(() => {
      persistTimers.delete(code);
      persistCodeNow(code);
    }, 400),
  );
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    for (const code of storesByCode.keys()) {
      const t = persistTimers.get(code);
      if (t) clearTimeout(t);
      persistCodeNow(code);
    }
  });
}

let lastLocalSaveAt: string | null = null;

export function getLastLocalSaveAt(): string | null {
  return lastLocalSaveAt;
}

function emit() {
  storeRevision += 1;
  consolidatedCache = null;
  listeners.forEach((l) => l());
}

export function getDafStoreForCode(code: string): DafStore {
  return ensureLoaded(code);
}

export function setDafStoreForCode(code: string, updater: (prev: DafStore) => DafStore) {
  const prev = ensureLoaded(code);
  storesByCode.set(code, updater(prev));
  persistCode(code);
  emit();
  void import("@/finance/lib/dafCloudSnapshots").then((m) => m.scheduleDafCloudPersist(code));
}

export function replaceDafStoreForCode(
  code: string,
  next: DafStore,
  options?: { skipCloudPersist?: boolean },
) {
  storesByCode.set(code, next);
  persistCode(code);
  emit();
  if (!options?.skipCloudPersist) {
    void import("@/finance/lib/dafCloudSnapshots").then((m) => m.scheduleDafCloudPersist(code));
  }
}

export function resetDafStoreForCode(code: string) {
  storesByCode.set(code, defaultStoreForCode(code));
  persistCode(code);
  emit();
  void import("@/finance/lib/dafCloudSnapshots").then((m) => m.scheduleDafCloudPersist(code));
}

/** @deprecated Préférer useDafStoreForSelection */
export function getDafStore(): DafStore {
  return getDafStoreForCode("MESELEC");
}

/** Écrit dans la société actuellement sélectionnée (mono-sélection). */
export function setDafStore(updater: (prev: DafStore) => DafStore) {
  setDafStoreForCode(getWriteSocieteCode(), updater);
}

export function replaceDafStore(next: DafStore) {
  replaceDafStoreForCode("MESELEC", next);
}

export function resetDafStore() {
  for (const code of ["MESELEC", "MESTP", "MESTERTIAIRE"]) {
    resetDafStoreForCode(code);
  }
}

export function useDafStore(): DafStore {
  return useDafStoreForSelection();
}

export function useDafStoreForSelection(): DafStore {
  const { selectedSocieteIds } = useCompanySelection();

  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => getSelectionStoreSnapshot(selectedSocieteIds),
    () => defaultStore(),
  );
}

export function useDafStoreMutation() {
  const { selectedSocieteIds, isConsolidated } = useCompanySelection();

  function setStore(updater: (prev: DafStore) => DafStore) {
    if (isConsolidated) {
      throw new Error(
        "Modification impossible en vue consolidée — sélectionnez une seule société.",
      );
    }
    const code = DAF_SOCIETE_BY_ID[selectedSocieteIds[0]!]?.code ?? "MESELEC";
    setDafStoreForCode(code, updater);
  }

  function resetCurrent() {
    const code = DAF_SOCIETE_BY_ID[selectedSocieteIds[0]!]?.code ?? "MESELEC";
    resetDafStoreForCode(code);
  }

  return { setStore, resetCurrent, isConsolidated, selectedSocieteIds };
}
