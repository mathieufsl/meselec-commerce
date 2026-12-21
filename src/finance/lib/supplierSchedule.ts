import type { SupplierInvoice } from "@/finance/lib/dafTypes";
import { addDays, format as formatDate, startOfWeek } from "date-fns";
import { fr } from "date-fns/locale";

export type SupplierSchedulePeriod = {
  id: string;
  label: string;
  start: string;
  end: string;
  amountTtc: number;
  count: number;
  invoices: SupplierInvoice[];
};

export type SupplierSchedule = {
  periods: SupplierSchedulePeriod[];
  nextFourWeeks: SupplierSchedulePeriod[];
  dueIn30Days: number;
  overdue: number;
};

function isPaid(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paid" || s === "paye" || s === "cancelled" || s === "annule" || s === "draft";
}

function openAmount(inv: SupplierInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function dueIso(inv: SupplierInvoice): string | null {
  const raw = (inv.dueDate || inv.date || "").trim();
  if (raw.length < 10) return null;
  return raw.slice(0, 10);
}

function weekKey(date: Date): string {
  const start = startOfWeek(date, { weekStartsOn: 1 });
  return formatDate(start, "yyyy-MM-dd");
}

function weekLabel(startIso: string): string {
  const start = new Date(`${startIso}T12:00:00`);
  const end = addDays(start, 6);
  return `${formatDate(start, "d MMM", { locale: fr })} – ${formatDate(end, "d MMM", { locale: fr })}`;
}

export function buildSupplierSchedule(
  invoices: SupplierInvoice[],
  referenceDate = new Date(),
): SupplierSchedule {
  const today = formatDate(referenceDate, "yyyy-MM-dd");
  const horizon30 = formatDate(addDays(referenceDate, 30), "yyyy-MM-dd");

  const open = invoices.filter((inv) => !isPaid(inv.status) && openAmount(inv) > 0);
  const byWeek = new Map<string, SupplierInvoice[]>();
  let dueIn30Days = 0;
  let overdue = 0;

  for (const inv of open) {
    const due = dueIso(inv);
    const amount = openAmount(inv);
    if (!due) continue;
    if (due < today) overdue += amount;
    if (due <= horizon30) dueIn30Days += amount;

    const key = weekKey(new Date(`${due}T12:00:00`));
    const list = byWeek.get(key) ?? [];
    list.push(inv);
    byWeek.set(key, list);
  }

  const periods = [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, invs]) => {
      const end = formatDate(addDays(new Date(`${start}T12:00:00`), 6), "yyyy-MM-dd");
      return {
        id: start,
        label: weekLabel(start),
        start,
        end,
        amountTtc: invs.reduce((s, inv) => s + openAmount(inv), 0),
        count: invs.length,
        invoices: invs.sort((a, b) => (dueIso(a) || "").localeCompare(dueIso(b) || "")),
      };
    });

  const nextFourWeeks: SupplierSchedulePeriod[] = [];
  for (let i = 0; i < 4; i++) {
    const start = formatDate(
      startOfWeek(addDays(referenceDate, i * 7), { weekStartsOn: 1 }),
      "yyyy-MM-dd",
    );
    const existing = periods.find((p) => p.id === start);
    if (existing) {
      nextFourWeeks.push(existing);
      continue;
    }
    const end = formatDate(addDays(new Date(`${start}T12:00:00`), 6), "yyyy-MM-dd");
    nextFourWeeks.push({
      id: start,
      label: weekLabel(start),
      start,
      end,
      amountTtc: 0,
      count: 0,
      invoices: [],
    });
  }

  return { periods, nextFourWeeks, dueIn30Days, overdue };
}
