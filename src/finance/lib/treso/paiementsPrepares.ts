import type { DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import { addDaysIso } from "@/finance/lib/treso/dates";
import {
  isSupplierArchived,
  isSupplierCreditNote,
  supplierDisplayName,
  supplierOpenAmount,
} from "@/finance/lib/supplierInvoiceState";

/**
 * Pennylane passe une facture à « payée » dès que le virement est préparé, avant qu'il
 * ne sorte de la banque. Une facture payée sans débit correspondant est donc gardée
 * au prévisionnel : l'argent n'est peut-être pas encore parti.
 *
 * Inversement : facture encore « ouverte » mais déjà débitée (lettrage banque, sync en
 * retard) → on la retire du prévisionnel pour ne pas compter deux fois.
 */
export type ReglementFacture = { date: string; libelle: string; montant: number };

export type EtatPaiements = {
  /** Payées dans Pennylane, aucun débit retrouvé : à décaisser. */
  prepares: SupplierInvoice[];
  /** Débit bancaire retrouvé, par id de facture (payée ou encore ouverte). */
  regles: Map<string, ReglementFacture>;
};

/** Petites dépenses carte (tickets) : rapprochées par Pennylane, pas des virements. */
const SEUIL = 100;
const FENETRE_JOURS = 120;
const CARTE = /carte bleue|^cb\b|carte/i;
const BRUIT = new Set(["sas", "sarl", "eurl", "france", "the", "les", "des", "societe", "ste"]);

function mots(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !BRUIT.has(t));
}

function idFacture(inv: SupplierInvoice): string {
  return inv.pennylaneId ?? inv.id;
}

/** « MES-2026001 » ↔ « MES2026001 » dans le libellé bancaire. */
function numeroDansLibelle(number: string | undefined, libelle: string): boolean {
  const compact = (number || "").replace(/[\s\-_/./]/g, "").toLowerCase();
  if (compact.length < 4) return false;
  return libelle
    .replace(/[\s\-_/./]/g, "")
    .toLowerCase()
    .includes(compact);
}

type Debit = {
  date: string;
  montant: number;
  libelle: string;
  mots: string[];
  reste: number;
};

function cents(n: number): number {
  return Math.round(n * 100);
}

/** Consomme le débit (exact ou groupé) et renvoie la ligne banque utilisée. */
function consommerDebit(
  inv: SupplierInvoice,
  ttc: number,
  debits: Debit[],
  byAmount: Map<number, Debit[]>,
): Debit | undefined {
  if (!inv.date) return undefined;
  const depuis = addDaysIso(inv.date, -3);
  const nom = mots(supplierDisplayName(inv) || "").map((t) => t.slice(0, 5));
  const duTiers = (d: Debit) =>
    nom.length > 0 && nom.some((n) => d.mots.some((m) => m.startsWith(n)));
  const exactDispo = (d: Debit) => d.date >= depuis && d.reste > 0.5 && Math.abs(d.reste - ttc) < 1;

  // Match exact via index montant (évite de rescanner toute la banque à chaque facture).
  const bucket = byAmount.get(cents(ttc)) ?? [];
  const cible =
    bucket.find((d) => exactDispo(d) && numeroDansLibelle(inv.number, d.libelle)) ??
    bucket.find((d) => exactDispo(d) && duTiers(d)) ??
    bucket.find((d) => exactDispo(d) && d.reste === d.montant);

  if (cible) {
    cible.reste = 0;
    return cible;
  }

  // Regroupement : plusieurs débits du même tiers (plus rare).
  const groupes = debits.filter((d) => d.date >= depuis && d.reste > 0.5 && duTiers(d));
  const dispo = groupes.reduce((s, d) => s + d.reste, 0);
  if (dispo + 1 < ttc) return undefined;
  let aCouvrir = ttc;
  let dernier: Debit | undefined;
  for (const d of groupes) {
    const pris = Math.min(d.reste, aCouvrir);
    d.reste -= pris;
    aCouvrir -= pris;
    dernier = d;
    if (aCouvrir <= 0.5) return dernier;
  }
  return undefined;
}

type CacheEntry = {
  today: string;
  bankLen: number;
  invLen: number;
  bankSig: string;
  result: EtatPaiements;
};

const etatCache = new WeakMap<object, CacheEntry>();

function bankSignature(bank: DafStore["bankTransactions"]): string {
  const list = bank ?? [];
  if (!list.length) return "0";
  const first = list[0]!;
  const last = list[list.length - 1]!;
  return `${list.length}:${first.id}:${last.id}:${last.date}:${last.amount}`;
}

export function etatPaiementsFournisseurs(store: DafStore, today: string): EtatPaiements {
  const bank = store.bankTransactions ?? [];
  const invs = store.supplierInvoices;
  const sig = bankSignature(bank);
  const cached = etatCache.get(store);
  if (
    cached &&
    cached.today === today &&
    cached.bankLen === bank.length &&
    cached.invLen === invs.length &&
    cached.bankSig === sig
  ) {
    return cached.result;
  }

  const debut = addDaysIso(today, -FENETRE_JOURS);
  const debits: Debit[] = bank
    .filter((t) => t.amount < 0 && t.date && t.date.slice(0, 10) <= today)
    .map((t) => ({
      date: t.date.slice(0, 10),
      montant: -t.amount,
      libelle: t.label || "",
      mots: mots(t.label || ""),
      reste: -t.amount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const byAmount = new Map<number, Debit[]>();
  for (const d of debits) {
    const k = cents(d.montant);
    const bucket = byAmount.get(k);
    if (bucket) bucket.push(d);
    else byAmount.set(k, [d]);
  }

  const candidates = invs
    .filter((inv) => {
      if (isSupplierArchived(inv) || isSupplierCreditNote(inv)) return false;
      const ttc = inv.amountTtc ?? 0;
      if (!(ttc >= SEUIL)) return false;
      if (!inv.date || inv.date < debut || inv.date > today) return false;
      if (CARTE.test(supplierDisplayName(inv) || "")) return false;
      const payee = inv.paymentStatus === "fully_paid" || inv.paymentStatus === "paid_offline";
      const ouverte = supplierOpenAmount(inv) > 0.005;
      if (!payee && !ouverte) return false;
      // Payée le jour même pour un petit montant : ticket réglé par carte, pas un virement.
      if (payee && inv.dueDate === inv.date && ttc < 500) return false;
      return true;
    })
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  const prepares: SupplierInvoice[] = [];
  const regles = new Map<string, ReglementFacture>();
  for (const inv of candidates) {
    const ttc = inv.amountTtc ?? 0;
    const payee = inv.paymentStatus === "fully_paid" || inv.paymentStatus === "paid_offline";
    const debit = consommerDebit(inv, ttc, debits, byAmount);
    if (debit) {
      regles.set(idFacture(inv), {
        date: debit.date,
        libelle: debit.libelle,
        montant: debit.montant,
      });
      continue;
    }
    if (payee) prepares.push(inv);
  }
  const result = { prepares, regles };
  etatCache.set(store, {
    today,
    bankLen: bank.length,
    invLen: invs.length,
    bankSig: sig,
    result,
  });
  return result;
}
