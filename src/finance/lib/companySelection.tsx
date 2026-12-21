import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  DEFAULT_SOCIETE_ID,
  getSocieteById,
  getSocietes,
  subscribeSocietes,
  societeLabel,
  useSocietes,
  type DafSociete,
} from "@/finance/lib/societes";
import { syncWriteSocieteCode } from "@/finance/lib/dafWriteTarget";

const STORAGE_KEY = "finance.selectedSocieteIds";

type CompanySelectionContextValue = {
  societes: DafSociete[];
  selectedSocieteIds: string[];
  isConsolidated: boolean;
  selectionLabel: string;
  primarySociete: DafSociete;
  setSelectedSocieteIds: (ids: string[]) => void;
  toggleSociete: (id: string) => void;
  selectSingle: (id: string) => void;
  selectAll: () => void;
  clearSelection: () => void;
};

const CompanySelectionContext = createContext<CompanySelectionContextValue | null>(null);

function readIds(): string[] {
  if (typeof window === "undefined") return [DEFAULT_SOCIETE_ID];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [DEFAULT_SOCIETE_ID];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return [DEFAULT_SOCIETE_ID];
    const known = getSocietes();
    const valid = parsed.filter(
      (id): id is string => typeof id === "string" && known.some((s) => s.id === id),
    );
    return valid.length > 0 ? valid : [DEFAULT_SOCIETE_ID];
  } catch {
    return [DEFAULT_SOCIETE_ID];
  }
}

let selectedIds = [DEFAULT_SOCIETE_ID];
const listeners = new Set<() => void>();

function getClientSelectedIds(): string[] {
  return selectedIds;
}

function getServerSelectedIds(): string[] {
  return [DEFAULT_SOCIETE_ID];
}

if (typeof window !== "undefined") {
  selectedIds = readIds();
}

function persist(ids: string[]) {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore */
    }
  }
}

function emit() {
  listeners.forEach((l) => l());
}

function setIds(next: string[]) {
  const known = getSocietes();
  const knownIds = new Set(known.map((s) => s.id));
  const fallback =
    known.find((s) => s.id === DEFAULT_SOCIETE_ID)?.id ??
    known.find((s) => s.actif)?.id ??
    known[0]?.id ??
    DEFAULT_SOCIETE_ID;
  const normalized =
    next.length === 0 ? [fallback] : [...new Set(next)].filter((id) => knownIds.has(id));
  selectedIds = normalized.length > 0 ? normalized : [fallback];
  persist(selectedIds);
  emit();
}

/** Drop selection ids that no longer exist in the registry. */
function pruneSelectionAgainstRegistry() {
  const known = new Set(getSocietes().map((s) => s.id));
  const next = selectedIds.filter((id) => known.has(id));
  if (next.length !== selectedIds.length) {
    setIds(next);
  }
}

export function CompanySelectionProvider({ children }: { children: ReactNode }) {
  const societes = useSocietes();
  const selectedSocieteIds = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getClientSelectedIds,
    getServerSelectedIds,
  );

  useEffect(() => {
    return subscribeSocietes(() => {
      pruneSelectionAgainstRegistry();
    });
  }, []);

  const isConsolidated = selectedSocieteIds.length > 1;

  useEffect(() => {
    if (!isConsolidated && selectedSocieteIds[0]) {
      const code = getSocieteById(selectedSocieteIds[0]!)?.code ?? "MESELEC";
      syncWriteSocieteCode(code);
    }
  }, [selectedSocieteIds, isConsolidated, societes]);

  const setSelectedSocieteIds = useCallback((ids: string[]) => setIds(ids), []);

  const toggleSociete = useCallback((id: string) => {
    setIds(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  }, []);

  const selectSingle = useCallback((id: string) => setIds([id]), []);
  const selectAll = useCallback(
    () =>
      setIds(
        getSocietes()
          .filter((s) => s.actif)
          .map((s) => s.id),
      ),
    [],
  );
  const clearSelection = useCallback(() => setIds([DEFAULT_SOCIETE_ID]), []);

  const primarySociete =
    getSocieteById(selectedSocieteIds[0]!) ?? societes.find((s) => s.actif) ?? societes[0]!;

  const value = useMemo<CompanySelectionContextValue>(
    () => ({
      societes,
      selectedSocieteIds,
      isConsolidated,
      selectionLabel: societeLabel(selectedSocieteIds),
      primarySociete,
      setSelectedSocieteIds,
      toggleSociete,
      selectSingle,
      selectAll,
      clearSelection,
    }),
    [
      societes,
      selectedSocieteIds,
      isConsolidated,
      primarySociete,
      setSelectedSocieteIds,
      toggleSociete,
      selectSingle,
      selectAll,
      clearSelection,
    ],
  );

  return (
    <CompanySelectionContext.Provider value={value}>{children}</CompanySelectionContext.Provider>
  );
}

export function useCompanySelection(): CompanySelectionContextValue {
  const ctx = useContext(CompanySelectionContext);
  if (!ctx) throw new Error("useCompanySelection requires CompanySelectionProvider");
  return ctx;
}
