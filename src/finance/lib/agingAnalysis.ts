import type { ClientInvoice } from "@/finance/lib/dafTypes";

export type AgingBucketId = "0-30" | "30-60" | "60-90" | "90+";

export type AgingBucket = {
  id: AgingBucketId;
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  amountTtc: number;
  invoices: ClientInvoice[];
};

export type AgingClientRow = {
  client: string;
  amountTtc: number;
  count: number;
};

export type AgingAnalysis = {
  buckets: AgingBucket[];
  totalAmountTtc: number;
  totalCount: number;
  topDebtors: AgingClientRow[];
};

const BUCKET_DEFS: Array<{
  id: AgingBucketId;
  label: string;
  minDays: number;
  maxDays: number | null;
}> = [
  { id: "0-30", label: "0–30 j", minDays: 0, maxDays: 30 },
  { id: "30-60", label: "30–60 j", minDays: 30, maxDays: 60 },
  { id: "60-90", label: "60–90 j", minDays: 60, maxDays: 90 },
  { id: "90+", label: "+90 j", minDays: 90, maxDays: null },
];

function isPaid(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "paye" || s === "paid" || s === "cancelled" || s === "annule" || s === "draft";
}

function invoiceOpenAmount(inv: ClientInvoice): number {
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function daysPastDue(inv: ClientInvoice, reference: Date): number {
  const raw = (inv.dueDate || inv.date || "").trim();
  if (!raw) return 0;
  const due = new Date(raw.slice(0, 10));
  if (Number.isNaN(due.getTime())) return 0;
  const ms = reference.getTime() - due.getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

function bucketForDays(days: number): AgingBucketId {
  if (days < 30) return "0-30";
  if (days < 60) return "30-60";
  if (days < 90) return "60-90";
  return "90+";
}

export function buildAgingAnalysis(
  invoices: ClientInvoice[],
  referenceDate = new Date(),
): AgingAnalysis {
  const buckets: AgingBucket[] = BUCKET_DEFS.map((d) => ({
    ...d,
    count: 0,
    amountTtc: 0,
    invoices: [],
  }));
  const byId = Object.fromEntries(buckets.map((b) => [b.id, b])) as Record<
    AgingBucketId,
    AgingBucket
  >;
  const byClient = new Map<string, AgingClientRow>();

  for (const inv of invoices) {
    if (isPaid(inv.status)) continue;
    const amount = invoiceOpenAmount(inv);
    if (amount <= 0) continue;
    const days = daysPastDue(inv, referenceDate);
    const bucket = byId[bucketForDays(days)];
    bucket.count += 1;
    bucket.amountTtc += amount;
    bucket.invoices.push(inv);

    const client = (inv.client || "Client inconnu").trim() || "Client inconnu";
    const row = byClient.get(client) ?? { client, amountTtc: 0, count: 0 };
    row.amountTtc += amount;
    row.count += 1;
    byClient.set(client, row);
  }

  const totalAmountTtc = buckets.reduce((s, b) => s + b.amountTtc, 0);
  const totalCount = buckets.reduce((s, b) => s + b.count, 0);
  const topDebtors = [...byClient.values()]
    .sort((a, b) => b.amountTtc - a.amountTtc)
    .slice(0, 5);

  return { buckets, totalAmountTtc, totalCount, topDebtors };
}

export function agingBucketToneClass(id: AgingBucketId): string {
  switch (id) {
    case "0-30":
      return "border-success/40 bg-success-subtle text-success";
    case "30-60":
      return "border-warning/40 bg-warning-subtle text-warning";
    case "60-90":
      return "border-orange-400/50 bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300";
    case "90+":
      return "border-error/40 bg-error-subtle text-error";
  }
}

export function agingBucketBarClass(id: AgingBucketId): string {
  switch (id) {
    case "0-30":
      return "bg-success";
    case "30-60":
      return "bg-warning";
    case "60-90":
      return "bg-orange-500";
    case "90+":
      return "bg-error";
  }
}
