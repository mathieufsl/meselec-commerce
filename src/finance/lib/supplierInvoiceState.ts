/** État des factures fournisseurs Pennylane : archivées, avoirs, nom du fournisseur, fusion de sync. */

import type { SupplierInvoice } from "@/finance/lib/dafTypes";

const CLOSED_STATUSES = new Set(["paid", "paye", "cancelled", "canceled", "annule", "archived"]);

export function isSupplierArchived(inv: SupplierInvoice): boolean {
  return inv.archived === true || (inv.status || "").toLowerCase() === "archived";
}

export function isSupplierCreditNote(inv: SupplierInvoice): boolean {
  if (inv.creditNote === true) return true;
  if ((inv.amountTtc ?? 0) < -0.005) return true;
  return /^avoir\b/i.test((inv.label || "").trim());
}

/**
 * Pennylane v2 ne renvoie que `supplier: { id, url }` : le nom vient du libellé généré
 * (« Facture YESS ELECTRIQUE - NAN-007945 (label généré) »).
 */
export function supplierNameFromLabel(label?: string, number?: string): string | undefined {
  let s = (label || "").trim();
  if (!s) return undefined;
  s = s.replace(/\s*\(label g[ée]n[ée]r[ée]\)\s*$/i, "");
  const prefix = /^(facture|avoir)\s+/i.exec(s);
  if (!prefix) return undefined;
  s = s.slice(prefix[0].length);
  const num = (number || "").trim();
  if (num && s.endsWith(` - ${num}`)) s = s.slice(0, -(num.length + 3));
  else if (!num && s.lastIndexOf(" - ") > 0) s = s.slice(0, s.lastIndexOf(" - "));
  s = s.trim();
  return s || undefined;
}

export function supplierDisplayName(inv: SupplierInvoice): string | undefined {
  return inv.supplier?.trim() || supplierNameFromLabel(inv.label, inv.number);
}

/**
 * Reste dû signé : > 0 à payer, < 0 avoir non imputé, 0 si payée, annulée ou archivée.
 * Sans remainingAmountTtc on considère la facture soldée (comportement historique).
 */
export function supplierOpenAmount(inv: SupplierInvoice): number {
  if (isSupplierArchived(inv)) return 0;
  if (CLOSED_STATUSES.has((inv.status || "").toLowerCase())) return 0;
  // Pennylane : payment_status « fully_paid » même si remaining / status sont encore sales
  // (sync partielle) → sinon la facture sort en double (ouverte + paiement préparé).
  const ps = (inv.paymentStatus || "").toLowerCase();
  if (ps === "fully_paid" || ps === "paid_offline") return 0;
  const reste = inv.remainingAmountTtc ?? 0;
  if (Math.abs(reste) <= 0.005) return 0;
  return isSupplierCreditNote(inv) ? -Math.abs(reste) : reste;
}

function supplierKey(inv: SupplierInvoice): string {
  if (inv.supplierId) return `id:${inv.supplierId}`;
  return `nom:${(supplierDisplayName(inv) || "").trim().toLowerCase()}`;
}

/**
 * Factures fournisseurs à décaisser. Un avoir ouvert vient en déduction des factures ouvertes
 * du même fournisseur (échéance la plus proche d'abord) ; le reliquat n'est pas projeté
 * (pas de remboursement spontané). Archivées / payées / avoirs seuls : ignorés.
 */
export function supplierPayables(
  invoices: SupplierInvoice[],
): Array<{ inv: SupplierInvoice; restant: number }> {
  const avoirs = new Map<string, number>();
  const ouvertes: Array<{ inv: SupplierInvoice; restant: number }> = [];
  for (const inv of invoices) {
    const reste = supplierOpenAmount(inv);
    if (reste < -0.005) {
      const k = supplierKey(inv);
      avoirs.set(k, (avoirs.get(k) ?? 0) + -reste);
    } else if (reste > 0.005) {
      ouvertes.push({ inv, restant: reste });
    }
  }
  if (avoirs.size) {
    const parEcheance = [...ouvertes].sort((a, b) =>
      (a.inv.dueDate || a.inv.date || "").localeCompare(b.inv.dueDate || b.inv.date || ""),
    );
    for (const o of parEcheance) {
      const k = supplierKey(o.inv);
      const credit = avoirs.get(k) ?? 0;
      if (credit <= 0.005) continue;
      const impute = Math.min(credit, o.restant);
      o.restant = Math.round((o.restant - impute) * 100) / 100;
      avoirs.set(k, credit - impute);
    }
  }
  return ouvertes.filter((o) => o.restant > 0.005);
}

function idOf(inv: SupplierInvoice): string {
  return inv.pennylaneId ?? inv.id;
}

/** Une ligne par id Pennylane (la dernière lue gagne). */
export function dedupeSupplierInvoices(list: SupplierInvoice[]): SupplierInvoice[] {
  const byId = new Map<string, SupplierInvoice>();
  for (const inv of list) byId.set(idOf(inv), inv);
  return [...byId.values()];
}

/**
 * Fusionne une récupération Pennylane dans le cache local.
 * - replace : sync complète, la liste reçue fait foi ;
 * - sinon : les factures reçues remplacent les mêmes ids, les autres sont conservées.
 * openIds (liste complète des factures non soldées, si le bridge l'a fournie) : une facture
 * ouverte en cache, absente des données reçues, est considérée comme soldée.
 */
export function mergeSupplierInvoices(
  prev: SupplierInvoice[],
  fetched: SupplierInvoice[],
  opts: { replace: boolean; openIds?: Set<string> | null },
): SupplierInvoice[] {
  const fetchedIds = new Set(fetched.map(idOf));
  const prevById = new Map(prev.map((inv) => [idOf(inv), inv]));
  const namesBySupplierId = new Map<string, string>();
  for (const inv of prev) {
    if (inv.supplierId && inv.supplier) namesBySupplierId.set(inv.supplierId, inv.supplier);
  }

  const kept: SupplierInvoice[] = [];
  if (!opts.replace) {
    for (const inv of prev) {
      if (fetchedIds.has(idOf(inv))) continue;
      if (opts.openIds && supplierOpenAmount(inv) !== 0 && !opts.openIds.has(idOf(inv))) {
        kept.push({ ...inv, remainingAmountTtc: 0, status: "paid", statusLabel: "Payée" });
      } else {
        kept.push(inv);
      }
    }
  }

  const incoming = fetched.map((inv) => {
    if (inv.supplier) return inv;
    const name =
      (inv.supplierId ? namesBySupplierId.get(inv.supplierId) : undefined) ??
      prevById.get(idOf(inv))?.supplier;
    return name ? { ...inv, supplier: name } : inv;
  });

  return dedupeSupplierInvoices([...kept, ...incoming]);
}
