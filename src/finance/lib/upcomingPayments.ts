import { addDays, addMonths, format as formatDate, setDate } from "date-fns";
import type { ClientInvoice, DafStore, RecurringPayment } from "@/finance/lib/dafTypes";
import { buildCollectionCalendar } from "@/finance/lib/dsoCalculation";
import { buildSocialEngine } from "@/finance/lib/socialEngine";
import { currentMonthKey } from "@/finance/lib/format";
import { applyPatternStatuses, detectSpendPatterns } from "@/finance/lib/patternDetection";

export type UpcomingPaymentNature =
  | "urssaf"
  | "tva"
  | "fournisseur"
  | "social"
  | "retraites"
  | "mutuelle"
  | "cibtp"
  | "autre"
  | "encaissement";

export type UpcomingPayment = {
  id: string;
  label: string;
  amount: number;
  dueDate: string;
  nature: UpcomingPaymentNature;
  source: "erp" | "manual" | "pattern" | "override";
  note?: string | undefined;
};

export type CashPassVerdict = {
  opening: number;
  totalOutflows: number;
  totalInflows: number;
  projectedClosing: number;
  payments: UpcomingPayment[];
  inflows: UpcomingPayment[];
  tensionDate: string | null;
  passes: boolean;
  lowestPoint: number;
};

function iso(d: Date): string {
  return formatDate(d, "yyyy-MM-dd");
}

function nextMonthDay(from: Date, day: number): Date {
  const candidate = setDate(from, day);
  if (candidate > from) return candidate;
  return setDate(addMonths(from, 1), day);
}

function isPaidClient(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paye" || s === "paid" || s === "cancelled" || s === "annule" || s === "draft";
}

function isPaidSupplier(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paid" || s === "paye" || s === "cancelled" || s === "annule" || s === "draft";
}

function openClientAmount(inv: ClientInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function delayForClient(store: DafStore, client?: string): number {
  const name = (client || "").trim().toLowerCase();
  const hit = store.clientTerms.find((t) => t.active && t.clientName.trim().toLowerCase() === name);
  return hit?.delayDays ?? 45;
}

function expectedClientDate(store: DafStore, inv: ClientInvoice): string | null {
  const override = store.clientInvoiceOverrides?.[inv.id]?.expectedDate;
  if (override && override.length >= 10) return override.slice(0, 10);
  if (inv.dueDate && inv.dueDate.length >= 10) return inv.dueDate.slice(0, 10);
  if (inv.date && inv.date.length >= 10) {
    return iso(
      addDays(new Date(`${inv.date.slice(0, 10)}T12:00:00`), delayForClient(store, inv.client)),
    );
  }
  return null;
}

function recurringAmountMonthly(p: RecurringPayment): number {
  const ttc = p.amountTtc || p.amountHt + p.amountTva;
  if (p.periodicity === "mensuel") return ttc;
  if (p.periodicity === "trimestriel") return ttc / 3;
  if (p.periodicity === "annuel") return ttc / 12;
  return ttc;
}

/** Agrège sorties et encaissements attendus sur l’horizon. */
export function buildUpcomingPayments(
  store: DafStore,
  horizonDays = 30,
  referenceDate = new Date(),
): { outflows: UpcomingPayment[]; inflows: UpcomingPayment[] } {
  const start = iso(referenceDate);
  const end = iso(addDays(referenceDate, horizonDays));
  const outflows: UpcomingPayment[] = [];
  const inflows: UpcomingPayment[] = [];

  const monthKey = currentMonthKey(referenceDate);
  const nextMonth = currentMonthKey(addMonths(referenceDate, 1));
  const social = buildSocialEngine(store, [monthKey, nextMonth]);
  const focusSocial = social.byMonth[nextMonth] ?? social.byMonth[monthKey];

  if (focusSocial) {
    const urssafDate = iso(nextMonthDay(referenceDate, 15));
    if (urssafDate >= start && urssafDate <= end && focusSocial.urssaf > 0) {
      outflows.push({
        id: "urssaf",
        label: "URSSAF",
        amount: focusSocial.urssaf,
        dueDate: urssafDate,
        nature: "urssaf",
        source: "pattern",
      });
    }
    const mutDate = iso(nextMonthDay(referenceDate, 5));
    if (mutDate >= start && mutDate <= end && focusSocial.mutuelle > 0) {
      outflows.push({
        id: "mutuelle",
        label: "Mutuelle",
        amount: focusSocial.mutuelle,
        dueDate: mutDate,
        nature: "mutuelle",
        source: "pattern",
      });
    }
    const retDate = iso(nextMonthDay(referenceDate, 10));
    if (retDate >= start && retDate <= end && focusSocial.retraite > 0) {
      outflows.push({
        id: "retraite",
        label: "Retraite",
        amount: focusSocial.retraite,
        dueDate: retDate,
        nature: "retraites",
        source: "pattern",
      });
    }
    if (focusSocial.cibtp > 0) {
      const cibtpDate = iso(nextMonthDay(referenceDate, 15));
      const month = referenceDate.getMonth();
      const isQuarterMonth = month % 3 === 2;
      if (isQuarterMonth && cibtpDate >= start && cibtpDate <= end) {
        outflows.push({
          id: "cibtp",
          label: "CIBTP",
          amount: focusSocial.cibtp,
          dueDate: cibtpDate,
          nature: "cibtp",
          source: "pattern",
        });
      }
    }
  }

  const tvaDay = store.settings.tvaDueDay ?? 24;
  const tvaDate = iso(nextMonthDay(referenceDate, tvaDay));
  const collections = buildCollectionCalendar(store, horizonDays, referenceDate);
  const expectedIn = collections.reduce((s, w) => s + w.amountTtc, 0);
  const rate = store.settings.tvaStandardRate;
  const tvaAmt = Math.max(
    0,
    expectedIn * (rate / (1 + rate)) - store.settings.tvaCreditReported * 0.1,
  );
  if (tvaDate >= start && tvaDate <= end && tvaAmt > 500) {
    outflows.push({
      id: "tva",
      label: "TVA",
      amount: Math.round(tvaAmt),
      dueDate: tvaDate,
      nature: "tva",
      source: "pattern",
    });
  }

  for (const inv of store.supplierInvoices ?? []) {
    if (isPaidSupplier(inv.status)) continue;
    const due = (inv.dueDate || inv.date || "").slice(0, 10);
    if (!due || due < start || due > end) continue;
    const amount = inv.remainingAmountTtc ?? inv.amountTtc ?? 0;
    if (amount <= 0) continue;
    outflows.push({
      id: `fourn-${inv.id}`,
      label: inv.supplier || inv.number || "Fournisseur",
      amount,
      dueDate: due,
      nature: "fournisseur",
      source: "erp",
    });
  }

  for (const p of store.recurringPayments.filter((r) => r.active)) {
    const amt = recurringAmountMonthly(p);
    if (amt <= 0) continue;
    const due = iso(nextMonthDay(referenceDate, 5));
    if (due < start || due > end) continue;
    outflows.push({
      id: `rec-${p.id}`,
      label: p.providerName || p.accountLabel,
      amount: amt,
      dueDate: due,
      nature: "autre",
      source: "manual",
    });
  }

  const patterns = applyPatternStatuses(
    detectSpendPatterns(
      store.bankTransactions ?? [],
      store.confirmedPatternIds,
      store.ignoredPatternIds,
    ),
    store,
  );
  for (const pat of patterns) {
    if (pat.status !== "confirmed" && pat.status !== "suggested") continue;
    if (pat.status === "suggested" && pat.averageAmount < 1000) continue;
    if (pat.nextDate < start || pat.nextDate > end) continue;
    if (outflows.some((o) => o.label.toLowerCase().includes(pat.normalizedLabel.slice(0, 12)))) {
      continue;
    }
    outflows.push({
      id: pat.id,
      label: pat.label,
      amount: pat.averageAmount,
      dueDate: pat.nextDate,
      nature: "autre",
      source: "pattern",
      note: `détecté ${pat.periodicity}`,
    });
  }

  for (const inv of store.clientInvoices) {
    if (isPaidClient(inv.status)) continue;
    const ov = store.clientInvoiceOverrides?.[inv.id];
    if (ov?.exclu) continue;
    const amount = openClientAmount(inv);
    if (amount <= 0) continue;
    const due = expectedClientDate(store, inv);
    if (!due || due < start || due > end) continue;
    inflows.push({
      id: `cli-${inv.id}`,
      label: inv.client || inv.number || "Client",
      amount,
      dueDate: due,
      nature: "encaissement",
      source: ov?.expectedDate ? "override" : "erp",
      note: ov?.note,
    });
  }

  outflows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);
  inflows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);

  return { outflows, inflows };
}

/** Verdict « est-ce que ça passe » sur l’horizon. */
export function buildCashPassVerdict(
  store: DafStore,
  horizonDays = 30,
  referenceDate = new Date(),
): CashPassVerdict {
  const { outflows, inflows } = buildUpcomingPayments(store, horizonDays, referenceDate);
  const opening = store.bankBalance ?? 0;
  const threshold = store.settings.alertTresoThreshold;
  let cursor = opening;
  let lowest = opening;
  let tensionDate: string | null = null;

  const events = [
    ...outflows.map((p) => ({ ...p, signed: -p.amount })),
    ...inflows.map((p) => ({ ...p, signed: p.amount })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  for (const e of events) {
    cursor += e.signed;
    if (cursor < lowest) lowest = cursor;
    if (cursor < threshold && !tensionDate) tensionDate = e.dueDate;
  }

  return {
    opening,
    totalOutflows: outflows.reduce((s, p) => s + p.amount, 0),
    totalInflows: inflows.reduce((s, p) => s + p.amount, 0),
    projectedClosing: cursor,
    payments: outflows,
    inflows,
    tensionDate,
    passes: lowest >= threshold,
    lowestPoint: lowest,
  };
}
