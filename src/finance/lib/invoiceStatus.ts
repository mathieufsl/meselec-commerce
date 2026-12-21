/** Libellés FR pour les statuts factures (évite late/paid/upcoming bruts Pennylane). */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

export type ClientsInvoiceSearch = {
  client?: string;
  chantier?: string;
  /** late/chase = à relancer client ; factor = suivi factor ; dehors = hors à venir ; upcoming = à venir. */
  status?: "late" | "upcoming" | "paid" | "factor" | "chase" | "dehors";
  invoice?: string;
  /** Filtre YYYY-MM sur échéance (dueDate sinon date). */
  dueMonth?: string;
  /** Plage échéance (YYYY-MM-DD). */
  dueFrom?: string;
  dueTo?: string;
  /** Plage date d'émission / facture (YYYY-MM-DD) — champ `date`. */
  issuedFrom?: string;
  issuedTo?: string;
  /** Plage encaissement prévu / libération (YYYY-MM-DD) — filtrée côté UI. */
  encFrom?: string;
  encTo?: string;
  /** Filtre mode d'encaissement. */
  mode?: "banque" | "factor";
  /** 1 = masquer soldées ; 0 = forcer affichage (tableau). */
  open?: "1" | "0";
};

/** Construit le search pour /postes/clients (drill-down). */
export function clientsInvoiceSearch(opts: {
  client?: string | undefined;
  chantier?: string | undefined;
  status?: "late" | "upcoming" | "paid" | "factor" | "chase" | "dehors" | undefined;
  invoice?: string | undefined;
  dueMonth?: string | undefined;
  dueFrom?: string | undefined;
  dueTo?: string | undefined;
  issuedFrom?: string | undefined;
  issuedTo?: string | undefined;
  encFrom?: string | undefined;
  encTo?: string | undefined;
  mode?: "banque" | "factor" | undefined;
  open?: "1" | "0" | undefined;
}): ClientsInvoiceSearch {
  const out: ClientsInvoiceSearch = {};
  const client = opts.client?.trim();
  const chantier = opts.chantier?.trim();
  const invoice = opts.invoice?.trim();
  const dueMonth = opts.dueMonth?.trim();
  const dueFrom = opts.dueFrom?.trim();
  const dueTo = opts.dueTo?.trim();
  const issuedFrom = opts.issuedFrom?.trim();
  const issuedTo = opts.issuedTo?.trim();
  const encFrom = opts.encFrom?.trim();
  const encTo = opts.encTo?.trim();
  if (client) out.client = client;
  if (chantier) out.chantier = chantier;
  if (opts.status) out.status = opts.status;
  if (invoice) out.invoice = invoice;
  if (dueMonth && ISO_MONTH.test(dueMonth)) out.dueMonth = dueMonth;
  if (dueFrom && ISO_DAY.test(dueFrom)) out.dueFrom = dueFrom;
  if (dueTo && ISO_DAY.test(dueTo)) out.dueTo = dueTo;
  if (issuedFrom && ISO_DAY.test(issuedFrom)) out.issuedFrom = issuedFrom;
  if (issuedTo && ISO_DAY.test(issuedTo)) out.issuedTo = issuedTo;
  if (encFrom && ISO_DAY.test(encFrom)) out.encFrom = encFrom;
  if (encTo && ISO_DAY.test(encTo)) out.encTo = encTo;
  if (opts.mode === "banque" || opts.mode === "factor") out.mode = opts.mode;
  if (opts.open === "1" || opts.open === "0") out.open = opts.open;
  return out;
}

export function invoiceMatchesClientsFilter(
  inv: {
    client?: string | undefined;
    chantierCode?: string | undefined;
    status?: string | undefined;
    dueDate?: string | undefined;
    date?: string | undefined;
  },
  filter: ClientsInvoiceSearch,
): boolean {
  if (filter.client) {
    const needle = filter.client.trim().toLowerCase();
    if (!(inv.client || "").trim().toLowerCase().includes(needle)) return false;
  }
  if (filter.chantier) {
    if ((inv.chantierCode || "").trim().toLowerCase() !== filter.chantier.trim().toLowerCase()) {
      return false;
    }
  }
  if (filter.status) {
    const s = (inv.status || "").toLowerCase();
    // late / chase / factor / dehors : filtrés côté UI via vueRecouvrement.
    if (
      filter.status === "late" ||
      filter.status === "chase" ||
      filter.status === "factor" ||
      filter.status === "dehors"
    ) {
      /* no-op — filtre métier dans ClientInvoicesWorkspace */
    } else if (filter.status === "upcoming" && !(s === "a_venir" || s === "upcoming")) {
      return false;
    } else if (filter.status === "paid" && !(s === "paye" || s === "paid")) {
      return false;
    }
  }
  const issuedDay = (inv.date || "").slice(0, 10);
  if (filter.issuedFrom && (!issuedDay || issuedDay < filter.issuedFrom)) return false;
  if (filter.issuedTo && (!issuedDay || issuedDay > filter.issuedTo)) return false;
  const dueDay = (inv.dueDate || inv.date || "").slice(0, 10);
  if (filter.dueMonth) {
    if (dueDay.slice(0, 7) !== filter.dueMonth) return false;
  }
  if (filter.dueFrom && (!dueDay || dueDay < filter.dueFrom)) return false;
  if (filter.dueTo && (!dueDay || dueDay > filter.dueTo)) return false;
  return true;
}

const CLIENT_STATUS_LABELS: Record<string, string> = {
  paye: "Payée",
  paid: "Payée",
  paye_partiel: "Partiellement payée",
  partially_paid: "Partiellement payée",
  a_venir: "À venir",
  upcoming: "À venir",
  en_retard: "En retard",
  late: "En retard",
  garantie: "Garantie",
  a_payer: "À payer",
  cancelled: "Annulée",
  canceled: "Annulée",
  draft: "Brouillon",
  archived: "Archivée",
};

export function clientStatusLabel(status?: string, statusLabel?: string): string {
  const raw = (status || statusLabel || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase().replace(/\s+/g, "_");
  return CLIENT_STATUS_LABELS[key] ?? CLIENT_STATUS_LABELS[raw] ?? capitalizeFr(raw);
}

function capitalizeFr(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function clientStatusToneClass(status?: string): string {
  const key = (status || "").toLowerCase();
  const map: Record<string, string> = {
    paye: "bg-success-subtle text-success",
    paid: "bg-success-subtle text-success",
    paye_partiel: "bg-warning-subtle text-warning",
    partially_paid: "bg-warning-subtle text-warning",
    a_venir: "bg-info-subtle text-info",
    upcoming: "bg-info-subtle text-info",
    en_retard: "bg-error-subtle text-error",
    late: "bg-error-subtle text-error",
    garantie: "bg-primary/10 text-primary",
    a_payer: "bg-warning-subtle text-warning",
    to_pay: "bg-warning-subtle text-warning",
    to_be_paid: "bg-warning-subtle text-warning",
    cancelled: "bg-muted text-muted-foreground",
    canceled: "bg-muted text-muted-foreground",
  };
  return map[key] || "bg-muted text-muted-foreground";
}

const SUPPLIER_STATUS_LABELS: Record<string, string> = {
  paid: "Payée",
  paye: "Payée",
  late: "En retard",
  en_retard: "En retard",
  to_pay: "À payer",
  to_be_paid: "À payer",
  a_payer: "À payer",
  upcoming: "À venir",
  a_venir: "À venir",
  draft: "Brouillon",
  archived: "Archivée",
  cancelled: "Annulée",
  canceled: "Annulée",
};

export function supplierStatusLabel(status?: string): string {
  const raw = (status || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase().replace(/\s+/g, "_");
  return SUPPLIER_STATUS_LABELS[key] ?? capitalizeFr(raw.replace(/_/g, " "));
}

export function supplierStatusToneClass(status?: string): string {
  return clientStatusToneClass(status);
}
