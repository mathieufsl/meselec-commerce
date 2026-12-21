import type { ClientInvoice, ClientPaymentTerm, DafStore } from "@/finance/lib/dafTypes";
import { addDays, format as formatDate, startOfWeek } from "date-fns";
import { fr } from "date-fns/locale";

export type DsoResult = {
  dsoDays: number | null;
  receivablesTtc: number;
  salesTtc12m: number;
};

export type CollectionWeek = {
  id: string;
  label: string;
  amountTtc: number;
  count: number;
};

function isPaid(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paye" || s === "paid" || s === "cancelled" || s === "annule" || s === "draft";
}

function amountTtc(inv: ClientInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function delayForClient(client: string | undefined, terms: ClientPaymentTerm[]): number {
  const name = (client || "").trim().toLowerCase();
  if (!name) return 45;
  const hit = terms.find((t) => t.active && t.clientName.trim().toLowerCase() === name);
  return hit?.delayDays ?? 45;
}

export function buildDso(store: DafStore, referenceDate = new Date()): DsoResult {
  const yearAgo = new Date(referenceDate);
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const yearAgoIso = formatDate(yearAgo, "yyyy-MM-dd");

  const receivablesTtc = store.clientInvoices
    .filter((inv) => !isPaid(inv.status))
    .reduce((s, inv) => s + amountTtc(inv), 0);

  const salesTtc12m = store.clientInvoices
    .filter((inv) => (inv.date || "") >= yearAgoIso)
    .reduce((s, inv) => s + Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0), 0);

  const dsoDays = salesTtc12m > 0 ? Math.round((receivablesTtc / salesTtc12m) * 365) : null;

  return { dsoDays, receivablesTtc, salesTtc12m };
}

export function buildCollectionCalendar(
  store: DafStore,
  daysAhead = 60,
  referenceDate = new Date(),
): CollectionWeek[] {
  const endIso = formatDate(addDays(referenceDate, daysAhead), "yyyy-MM-dd");
  const byWeek = new Map<string, { amount: number; count: number }>();

  for (const inv of store.clientInvoices) {
    if (isPaid(inv.status)) continue;
    const amt = amountTtc(inv);
    if (amt <= 0) continue;

    let expected: string | null = null;
    const override = store.clientInvoiceOverrides?.[inv.id]?.expectedDate;
    if (override && override.length >= 10) {
      expected = override.slice(0, 10);
    } else if (inv.dueDate && inv.dueDate.length >= 10) {
      expected = inv.dueDate.slice(0, 10);
    } else if (inv.date && inv.date.length >= 10) {
      const delay = delayForClient(inv.client, store.clientTerms);
      expected = formatDate(
        addDays(new Date(`${inv.date.slice(0, 10)}T12:00:00`), delay),
        "yyyy-MM-dd",
      );
    }
    if (!expected || expected > endIso) continue;

    const start = formatDate(
      startOfWeek(new Date(`${expected}T12:00:00`), { weekStartsOn: 1 }),
      "yyyy-MM-dd",
    );
    const row = byWeek.get(start) ?? { amount: 0, count: 0 };
    row.amount += amt;
    row.count += 1;
    byWeek.set(start, row);
  }

  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 8)
    .map(([start, row]) => {
      const end = addDays(new Date(`${start}T12:00:00`), 6);
      return {
        id: start,
        label: `${formatDate(new Date(`${start}T12:00:00`), "d MMM", { locale: fr })} – ${formatDate(end, "d MMM", { locale: fr })}`,
        amountTtc: row.amount,
        count: row.count,
      };
    });
}

export function dsoTone(dsoDays: number | null): "good" | "warn" | "bad" | "default" {
  if (dsoDays == null) return "default";
  if (dsoDays < 45) return "good";
  if (dsoDays <= 60) return "warn";
  return "bad";
}
