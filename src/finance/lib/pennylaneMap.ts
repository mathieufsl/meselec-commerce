import type {
  BankTransaction,
  ClientInvoice,
  ClientKpis,
  SupplierInvoice,
  TrialBalanceAccountRow,
} from "@/finance/lib/dafTypes";
import { clientStatusLabel, supplierStatusLabel } from "@/finance/lib/invoiceStatus";
import { aggregateTbTotals } from "@/finance/lib/pnlEngine";
import { supplierNameFromLabel } from "@/finance/lib/supplierInvoiceState";

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function asString(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function listItems(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const rec = asRecord(payload);
  if (!rec) return [];
  const items = rec["items"];
  if (Array.isArray(items)) return items;
  const invoices = rec["invoices"];
  if (Array.isArray(invoices)) return invoices;
  return [];
}

function assignOptional<T extends object>(
  base: T,
  extras: { [K in keyof T]?: T[K] | undefined },
): T {
  const out: T = { ...base };
  for (const key of Object.keys(extras) as Array<keyof T>) {
    const value = extras[key];
    if (value !== undefined) out[key] = value as T[keyof T];
  }
  return out;
}

const CLIENT_STATUS_MAP: Record<string, NonNullable<ClientInvoice["status"]>> = {
  paid: "paye",
  partially_paid: "paye_partiel",
  upcoming: "a_venir",
  late: "en_retard",
  archived: "paye",
  cancelled: "paye",
  draft: "a_venir",
};

function mapClientStatus(
  raw: string | undefined,
  paid?: boolean,
): NonNullable<ClientInvoice["status"]> {
  if (paid === true) return "paye";
  if (!raw) return "a_venir";
  return CLIENT_STATUS_MAP[raw] ?? raw;
}

function customerNameFromInvoice(
  inv: Record<string, unknown>,
  customersById: Record<string, string>,
): string | undefined {
  const nested = asRecord(inv["customer"]);
  if (nested) {
    const label =
      asString(nested["name"]) ||
      asString(nested["company_name"]) ||
      asString(nested["legal_name"]) ||
      [asString(nested["first_name"]), asString(nested["last_name"])].filter(Boolean).join(" ");
    if (label) return label;
    if (nested["id"] != null) {
      const fromMap = customersById[String(nested["id"])];
      if (fromMap) return fromMap;
    }
  }
  if (inv["customer_id"] != null) {
    const fromMap = customersById[String(inv["customer_id"])];
    if (fromMap) return fromMap;
  }
  return asString(inv["customer_name"]);
}

export function mapPennylaneBankSummary(payload: unknown): {
  bankBalance: number;
  bankRefreshedAt: string;
} {
  const rec = asRecord(payload);
  const items = listItems(payload);
  let total = 0;
  for (const item of items) {
    const row = asRecord(item);
    if (!row) continue;
    total += asNumber(row["balance"]) ?? 0;
  }
  return {
    bankBalance: total,
    bankRefreshedAt: asString(rec?.["refreshed_at"]) ?? new Date().toISOString(),
  };
}

export function mapPennylaneClientInvoices(payload: unknown): {
  clientInvoices: ClientInvoice[];
  clientKpis: ClientKpis;
  refreshedAt?: string;
} {
  const rec = asRecord(payload);
  const customersRaw = asRecord(rec?.["customers_by_id"]) ?? {};
  const customersById: Record<string, string> = {};
  for (const [k, v] of Object.entries(customersRaw)) {
    if (typeof v === "string") customersById[k] = v;
  }

  const invoices: ClientInvoice[] = [];
  for (const item of listItems(payload)) {
    const inv = asRecord(item);
    if (!inv || inv["id"] == null) continue;
    if (inv["draft"] === true) continue;
    if (inv["credit_note"] === true) continue;

    const archived = asString(inv["archived_at"]) != null || asString(inv["status"]) === "archived";
    const status = archived
      ? "paye"
      : mapClientStatus(asString(inv["status"]), inv["paid"] === true);
    const amountTtc = asNumber(inv["amount"]) ?? asNumber(inv["currency_amount"]);
    const tax = asNumber(inv["tax"]);
    const amountHt =
      asNumber(inv["currency_amount_before_tax"]) ??
      (amountTtc != null && tax != null ? amountTtc - tax : undefined);
    const templateRec = asRecord(inv["customer_invoice_template"]);
    const invoiceTemplateId =
      asNumber(templateRec?.["id"]) ?? asNumber(inv["customer_invoice_template_id"]);

    invoices.push(
      assignOptional<ClientInvoice>(
        { id: String(inv["id"]), status, pennylaneId: String(inv["id"]) },
        {
          number: asString(inv["invoice_number"]),
          client: customerNameFromInvoice(inv, customersById),
          statusLabel: archived ? "Archivée" : clientStatusLabel(status, asString(inv["status"])),
          archived: archived || undefined,
          amountTtc,
          amountHt,
          amountTva: tax ?? asNumber(inv["currency_tax"]),
          remainingAmountTtc: asNumber(inv["remaining_amount_with_tax"]),
          date: asString(inv["date"]),
          dueDate: asString(inv["deadline"]),
          comment: asString(inv["label"]),
          publicFileUrl: asString(inv["public_file_url"]),
          filename: asString(inv["filename"]),
          invoiceTemplateId:
            invoiceTemplateId != null && Number.isFinite(invoiceTemplateId)
              ? Math.trunc(invoiceTemplateId)
              : undefined,
        },
      ),
    );
  }

  const clientKpis = buildClientKpisFromPennylane(invoices);

  const refreshedAt = asString(rec?.["refreshed_at"]);
  return refreshedAt
    ? { clientInvoices: invoices, clientKpis, refreshedAt }
    : { clientInvoices: invoices, clientKpis };
}

function openClientAmount(inv: ClientInvoice): number {
  const s = (inv.status || "").toLowerCase();
  if (s === "paye" || s === "paid") return 0;
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

/** KPIs clients dérivés de Pennylane (restes ouverts). */
export function buildClientKpisFromPennylane(invoices: ClientInvoice[]): ClientKpis {
  const clientKpis: ClientKpis = { aVenir: 0, garantie: 0, enRetard: 0 };
  for (const inv of invoices) {
    const s = (inv.status || "").toLowerCase();
    const amt = openClientAmount(inv);
    if (amt <= 0) continue;
    if (s === "a_venir" || s === "upcoming") clientKpis.aVenir += amt;
    else if (s === "en_retard" || s === "late") clientKpis.enRetard += amt;
    else if (s === "paye_partiel" || s === "partially_paid" || s === "garantie") {
      clientKpis.garantie += amt;
    }
  }
  return {
    aVenir: Math.round(clientKpis.aVenir * 100) / 100,
    garantie: Math.round(clientKpis.garantie * 100) / 100,
    enRetard: Math.round(clientKpis.enRetard * 100) / 100,
  };
}

export function mapPennylaneSupplierInvoices(payload: unknown): SupplierInvoice[] {
  const suppliersById: Record<string, string> = {};
  for (const [k, v] of Object.entries(asRecord(asRecord(payload)?.["suppliers_by_id"]) ?? {})) {
    if (typeof v === "string" && v.trim()) suppliersById[k] = v.trim();
  }
  const out: SupplierInvoice[] = [];
  for (const item of listItems(payload)) {
    const inv = asRecord(item);
    if (!inv || inv["id"] == null) continue;
    if (inv["draft"] === true) continue;

    const supplier = asRecord(inv["supplier"]);
    const supplierName =
      asString(supplier?.["name"]) ||
      asString(supplier?.["company_name"]) ||
      asString(supplier?.["legal_name"]) ||
      asString(inv["supplier_name"]) ||
      asString(inv["thirdparty_name"]) ||
      undefined;

    const ledger = asRecord(inv["ledger_account"]) ?? asRecord(inv["plan_item"]);
    const paymentStatus = asString(inv["payment_status"]);
    const archived =
      asString(inv["archived_at"]) != null || asString(inv["accounting_status"]) === "archived";
    const paid =
      inv["paid"] === true || paymentStatus === "fully_paid" || paymentStatus === "paid_offline";
    // v2 n'expose pas `status` : on le déduit de archived_at / paid / payment_status.
    const statusRaw = archived
      ? "archived"
      : paid
        ? "paid"
        : (asString(inv["status"]) ?? paymentStatus);
    const label = asString(inv["label"]);
    let amountTtc = asNumber(inv["amount"]) ?? asNumber(inv["currency_amount"]);
    let tax = asNumber(inv["tax"]) ?? asNumber(inv["currency_tax"]);
    let amountHt =
      asNumber(inv["currency_amount_before_tax"]) ??
      (amountTtc != null && tax != null ? amountTtc - tax : undefined);
    let remaining = asNumber(inv["remaining_amount_with_tax"]);
    const creditNote =
      inv["credit_note"] === true ||
      (amountTtc != null && amountTtc < 0) ||
      /^avoir\b/i.test(label ?? "");
    if (creditNote) {
      const neg = (n: number | undefined) => (n == null ? n : -Math.abs(n));
      amountTtc = neg(amountTtc);
      tax = neg(tax);
      amountHt = neg(amountHt);
      remaining = neg(remaining);
    }
    if (archived || paid) remaining = 0;
    const supplierId = supplier?.["id"] != null ? String(supplier["id"]) : undefined;
    const number = asString(inv["invoice_number"]);

    out.push(
      assignOptional<SupplierInvoice>(
        { id: String(inv["id"]), pennylaneId: String(inv["id"]) },
        {
          number,
          supplier:
            supplierName ??
            (supplierId ? suppliersById[supplierId] : undefined) ??
            supplierNameFromLabel(label, number),
          supplierId,
          archived: archived || undefined,
          creditNote: creditNote || undefined,
          paymentStatus,
          updatedAt: asString(inv["updated_at"]),
          accountNumber: asString(ledger?.["number"]) ?? asString(inv["account_number"]),
          accountLabel: asString(ledger?.["label"]) ?? asString(inv["account_label"]),
          amountTtc,
          amountHt,
          amountTva: tax,
          remainingAmountTtc: remaining,
          date: asString(inv["date"]),
          dueDate: asString(inv["deadline"]) ?? asString(inv["due_date"]),
          status: statusRaw,
          statusLabel: supplierStatusLabel(statusRaw),
          publicFileUrl: asString(inv["public_file_url"]),
          filename: asString(inv["filename"]),
          label,
        },
      ),
    );
  }
  return out;
}

export function mapPennylaneTrialBalanceMonths(payload: unknown): {
  trialBalanceRowsByMonth: Record<string, TrialBalanceAccountRow[]>;
  trialBalanceByMonth: Record<string, { produits: number; charges: number }>;
} {
  const rows: Array<{ month_key?: string; rows?: unknown[]; error?: string | null }> =
    Array.isArray(payload)
      ? (payload as Array<{ month_key?: string; rows?: unknown[]; error?: string | null }>)
      : payload && typeof payload === "object" && "month_key" in (payload as object)
        ? [payload as { month_key?: string; rows?: unknown[]; error?: string | null }]
        : [];

  const trialBalanceRowsByMonth: Record<string, TrialBalanceAccountRow[]> = {};
  for (const month of rows) {
    const key = asString(month.month_key);
    if (!key) continue;
    const mapped: TrialBalanceAccountRow[] = [];
    for (const raw of month.rows ?? []) {
      const r = asRecord(raw);
      const number = asString(r?.["number"]);
      if (!r || !number) continue;
      mapped.push(
        assignOptional<TrialBalanceAccountRow>(
          {
            number,
            label: asString(r["label"]) ?? number,
            debits: asString(r["debits"]) ?? "0",
            credits: asString(r["credits"]) ?? "0",
          },
          {
            formatted_number: asString(r["formatted_number"]),
            balance: asString(r["balance"]),
          },
        ),
      );
    }
    trialBalanceRowsByMonth[key] = mapped;
  }

  return {
    trialBalanceRowsByMonth,
    trialBalanceByMonth: aggregateTbTotals(trialBalanceRowsByMonth),
  };
}

export function mapPennylaneBankTransactions(payload: unknown): BankTransaction[] {
  const out: BankTransaction[] = [];
  for (const item of listItems(payload)) {
    const tx = asRecord(item);
    if (!tx || tx["id"] == null) continue;
    const amount = asNumber(tx["amount"]) ?? asNumber(tx["currency_amount"]);
    const date = asString(tx["date"]);
    if (amount == null || !date) continue;
    const bank = asRecord(tx["bank_account"]);
    out.push(
      assignOptional<BankTransaction>(
        { id: String(tx["id"]), date, amount },
        {
          label: asString(tx["label"]),
          currency: asString(tx["currency"]),
          bankAccountId: bank?.["id"] != null ? String(bank["id"]) : undefined,
        },
      ),
    );
  }
  return out;
}

export type PennylaneHydrationPatch = {
  bankBalance: number;
  bankRefreshedAt: string;
  bankTransactions: BankTransaction[];
  clientInvoices: ClientInvoice[];
  clientKpis: ClientKpis;
  supplierInvoices: SupplierInvoice[];
  trialBalanceRowsByMonth: Record<string, TrialBalanceAccountRow[]>;
  trialBalanceByMonth: Record<string, { produits: number; charges: number }>;
  lastSyncAt: string;
};

export function buildPennylaneHydrationPatch(input: {
  bankSummary: unknown;
  bankTransactions?: unknown;
  clientInvoices: unknown;
  supplierInvoices: unknown;
  trialBalance: unknown;
  syncedAt?: string;
}): PennylaneHydrationPatch {
  const bank = mapPennylaneBankSummary(input.bankSummary);
  const bankTransactions = mapPennylaneBankTransactions(input.bankTransactions);
  const clients = mapPennylaneClientInvoices(input.clientInvoices);
  const suppliers = mapPennylaneSupplierInvoices(input.supplierInvoices);
  const tb = mapPennylaneTrialBalanceMonths(input.trialBalance);
  const lastSyncAt =
    input.syncedAt ?? clients.refreshedAt ?? bank.bankRefreshedAt ?? new Date().toISOString();

  return {
    bankBalance: bank.bankBalance,
    bankRefreshedAt: bank.bankRefreshedAt,
    bankTransactions,
    clientInvoices: clients.clientInvoices,
    clientKpis: clients.clientKpis,
    supplierInvoices: suppliers,
    trialBalanceRowsByMonth: tb.trialBalanceRowsByMonth,
    trialBalanceByMonth: tb.trialBalanceByMonth,
    lastSyncAt,
  };
}
