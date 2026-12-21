/**
 * Agrégation des factures Pennylane en fiches fournisseur (outil /postes/virements).
 */

import type { SupplierInvoice } from "@/finance/lib/dafTypes";
import {
  isSupplierArchived,
  isSupplierCreditNote,
  supplierDisplayName,
  supplierOpenAmount,
} from "@/finance/lib/supplierInvoiceState";

export type FournisseurFiche = {
  key: string;
  name: string;
  supplierId?: string | undefined;
  /** Reste dû net (avoirs déjà imputés sur les ouvertes). */
  aPayer: number;
  /** Part échue (dueDate < today) du reste dû. */
  enRetard: number;
  openCount: number;
  lateCount: number;
  paidCount: number;
  totalCount: number;
  /** Plus ancienne échéance ouverte. */
  nextDue: string | null;
  invoices: SupplierInvoice[];
};

function supplierKey(inv: SupplierInvoice): string {
  if (inv.supplierId) return `id:${inv.supplierId}`;
  const nom = (supplierDisplayName(inv) || "").trim().toLowerCase();
  return nom ? `nom:${nom}` : `orphan:${inv.id}`;
}

function openAmountPositive(inv: SupplierInvoice): number {
  const reste = supplierOpenAmount(inv);
  return reste > 0.005 ? reste : 0;
}

function isPaidLike(inv: SupplierInvoice): boolean {
  if (isSupplierArchived(inv)) return false;
  if (isSupplierCreditNote(inv)) return false;
  const s = (inv.status || "").toLowerCase();
  if (s === "paid" || s === "paye" || s === "cancelled" || s === "canceled" || s === "annule") {
    return true;
  }
  return Math.abs(supplierOpenAmount(inv)) <= 0.005 && !isSupplierArchived(inv);
}

function dueIso(inv: SupplierInvoice): string | null {
  const raw = (inv.dueDate || inv.date || "").trim();
  return raw.length >= 10 ? raw.slice(0, 10) : null;
}

/**
 * Une fiche par fournisseur. Les avoirs ouverts réduisent le « à payer » du même
 * fournisseur (échéance la plus proche d'abord), comme supplierPayables.
 */
export function buildFournisseurFiches(
  invoices: SupplierInvoice[],
  today = new Date().toISOString().slice(0, 10),
): FournisseurFiche[] {
  const groups = new Map<string, SupplierInvoice[]>();
  for (const inv of invoices) {
    const k = supplierKey(inv);
    const list = groups.get(k) ?? [];
    list.push(inv);
    groups.set(k, list);
  }

  const fiches: FournisseurFiche[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const name =
      sorted.map((i) => supplierDisplayName(i)).find((n) => n && !/^fournisseur\s*#/i.test(n)) ||
      sorted[0]?.label ||
      "Fournisseur";
    const supplierId = sorted.find((i) => i.supplierId)?.supplierId;

    let avoirCredit = 0;
    const ouvertes: Array<{ inv: SupplierInvoice; restant: number }> = [];
    let paidCount = 0;
    for (const inv of sorted) {
      if (isSupplierArchived(inv)) continue;
      const reste = supplierOpenAmount(inv);
      if (reste < -0.005) avoirCredit += -reste;
      else if (reste > 0.005) ouvertes.push({ inv, restant: reste });
      else if (isPaidLike(inv)) paidCount += 1;
    }

    ouvertes.sort((a, b) =>
      (a.inv.dueDate || a.inv.date || "").localeCompare(b.inv.dueDate || b.inv.date || ""),
    );
    for (const o of ouvertes) {
      if (avoirCredit <= 0.005) break;
      const impute = Math.min(avoirCredit, o.restant);
      o.restant = Math.round((o.restant - impute) * 100) / 100;
      avoirCredit -= impute;
    }
    const netOuvertes = ouvertes.filter((o) => o.restant > 0.005);

    let aPayer = 0;
    let enRetard = 0;
    let lateCount = 0;
    let nextDue: string | null = null;
    for (const o of netOuvertes) {
      aPayer += o.restant;
      const due = dueIso(o.inv);
      if (due && due < today) {
        enRetard += o.restant;
        lateCount += 1;
      }
      if (due && (!nextDue || due < nextDue)) nextDue = due;
    }

    fiches.push({
      key,
      name,
      supplierId,
      aPayer: Math.round(aPayer * 100) / 100,
      enRetard: Math.round(enRetard * 100) / 100,
      openCount: netOuvertes.length,
      lateCount,
      paidCount,
      totalCount: sorted.length,
      nextDue,
      invoices: sorted,
    });
  }

  return fiches.sort((a, b) => {
    if (b.aPayer !== a.aPayer) return b.aPayer - a.aPayer;
    if (b.enRetard !== a.enRetard) return b.enRetard - a.enRetard;
    return a.name.localeCompare(b.name, "fr");
  });
}

export function kpisFournisseurs(fiches: FournisseurFiche[]): {
  aPayer: number;
  enRetard: number;
  nbFournisseursOuverts: number;
  nbEnRetard: number;
  nbFournisseurs: number;
} {
  let aPayer = 0;
  let enRetard = 0;
  let nbFournisseursOuverts = 0;
  let nbEnRetard = 0;
  for (const f of fiches) {
    aPayer += f.aPayer;
    enRetard += f.enRetard;
    if (f.aPayer > 0.005) nbFournisseursOuverts += 1;
    if (f.enRetard > 0.005) nbEnRetard += 1;
  }
  return {
    aPayer: Math.round(aPayer * 100) / 100,
    enRetard: Math.round(enRetard * 100) / 100,
    nbFournisseursOuverts,
    nbEnRetard,
    nbFournisseurs: fiches.length,
  };
}

/** Montant ouvert d'une facture (après imputation éventuelle côté fiche). */
export function invoiceDisplayOpen(inv: SupplierInvoice): number {
  return openAmountPositive(inv);
}
