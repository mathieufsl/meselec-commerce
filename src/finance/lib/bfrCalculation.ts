import type { ClientInvoice, DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import { currentMonthKey } from "@/finance/lib/format";

export type BfrSnapshot = {
  monthKey: string;
  creances: number;
  dettes: number;
  bfr: number;
  recordedAt: string;
};

export type BfrAnalysis = {
  creances: number;
  dettes: number;
  bfr: number;
  previousBfr: number | null;
  deltaM1: number | null;
  history: BfrSnapshot[];
  aboveThreshold: boolean;
};

function isPaid(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paye" || s === "paid" || s === "cancelled" || s === "annule" || s === "draft";
}

function openClient(inv: ClientInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function openSupplier(inv: SupplierInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

export function computeBfrPoint(store: DafStore): Omit<BfrSnapshot, "recordedAt"> {
  const creances = store.clientInvoices
    .filter((inv) => !isPaid(inv.status))
    .reduce((s, inv) => s + openClient(inv), 0);
  const dettes = store.supplierInvoices
    .filter((inv) => !isPaid(inv.status))
    .reduce((s, inv) => s + openSupplier(inv), 0);
  return {
    monthKey: currentMonthKey(),
    creances,
    dettes,
    bfr: creances - dettes,
  };
}

export function buildBfrAnalysis(store: DafStore): BfrAnalysis {
  const point = computeBfrPoint(store);
  const history = [...(store.bfrHistory ?? [])]
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .slice(-6);
  const previous =
    [...history].reverse().find((h) => h.monthKey < point.monthKey) ??
    (history.length >= 2 ? history[history.length - 2] : null);
  const threshold = store.settings.alertBfrThreshold ?? 0;
  return {
    creances: point.creances,
    dettes: point.dettes,
    bfr: point.bfr,
    previousBfr: previous?.bfr ?? null,
    deltaM1: previous != null ? point.bfr - previous.bfr : null,
    history: history.length
      ? history
      : [{ ...point, recordedAt: new Date().toISOString() }],
    aboveThreshold: threshold > 0 && point.bfr > threshold,
  };
}

/** À appeler après sync Pennylane : upsert le point du mois courant. */
export function upsertBfrHistory(store: DafStore): BfrSnapshot[] {
  const point = computeBfrPoint(store);
  const next: BfrSnapshot = { ...point, recordedAt: new Date().toISOString() };
  const prev = store.bfrHistory ?? [];
  const without = prev.filter((h) => h.monthKey !== point.monthKey);
  return [...without, next].sort((a, b) => a.monthKey.localeCompare(b.monthKey)).slice(-18);
}
