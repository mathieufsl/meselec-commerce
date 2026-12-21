/**
 * Rapproche une avance factor (~80 % TTC) d'un crédit bancaire Pennylane
 * (libellé factor / client) pour cocher « Avance factor reçue » avec preuve.
 */

import type { BankTransaction, ClientInvoice } from "@/finance/lib/dafTypes";
import { addDaysIso } from "@/finance/lib/treso/dates";
import type { TresoReglages } from "@/finance/lib/treso/types";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";

export type VirementFactorCandidat = {
  txId: string;
  date: string;
  montant: number;
  libelle: string;
  /** Écart absolu vs avance théorique. */
  ecart: number;
};

const FACTOR_RE = /factor|affactur|gefact|cose|cofacr|bfr\b/i;
const BRUIT = new Set(["sas", "sarl", "eurl", "france", "the", "les", "des", "societe", "ste"]);

function mots(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !BRUIT.has(t));
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Avance nette typique (quotité − commission), hors frais fixes. */
export function avanceFactorTheoriqueNette(
  inv: Pick<ClientInvoice, "amountTtc" | "amountHt">,
  reglages: TresoReglages = DEFAULT_TRESO_REGLAGES,
): number {
  const total = Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
  if (!(total > 0)) return 0;
  const q = reglages.affacturageQuotite > 0 ? reglages.affacturageQuotite : 0.8;
  const com = Math.max(0, reglages.affacturageCommission);
  return round2(total * q - total * com - (reglages.affacturageFraisFixes || 0));
}

/**
 * Crédits banque susceptibles d'être l'avance factor de cette facture.
 * Priorité : montant proche + (mot factor OU nom client) + date ≥ facture − 3 j.
 */
export function candidatsVirementFactor(
  inv: ClientInvoice,
  bank: BankTransaction[],
  opts?: { reglages?: TresoReglages; today?: string; limit?: number },
): VirementFactorCandidat[] {
  const avance = avanceFactorTheoriqueNette(inv, opts?.reglages);
  if (!(avance >= 100)) return [];
  const since = inv.date ? addDaysIso(inv.date.slice(0, 10), -3) : "2000-01-01";
  const today = opts?.today ?? "2099-12-31";
  const clientMots = mots(inv.client || "");
  const out: VirementFactorCandidat[] = [];

  for (const tx of bank) {
    if (!(tx.amount > 0) || !tx.date) continue;
    const d = tx.date.slice(0, 10);
    if (d < since || d > today) continue;
    const montant = round2(tx.amount);
    const ecart = Math.abs(montant - avance);
    // Tolérance : 2 % de l'avance ou 30 € (arrondis / frais).
    if (ecart > Math.max(30, avance * 0.02) + 1) continue;
    const lib = tx.label || "";
    const libMots = mots(lib);
    const matchFactor = FACTOR_RE.test(lib);
    const matchClient =
      clientMots.length > 0 &&
      clientMots.some((n) =>
        libMots.some((m) => m.startsWith(n.slice(0, 5)) || n.startsWith(m.slice(0, 5))),
      );
    if (!matchFactor && !matchClient) continue;
    out.push({
      txId: tx.id,
      date: d,
      montant,
      libelle: lib,
      ecart,
    });
  }

  out.sort((a, b) => a.ecart - b.ecart || b.date.localeCompare(a.date));
  return out.slice(0, opts?.limit ?? 5);
}

export function meilleurVirementFactor(
  inv: ClientInvoice,
  bank: BankTransaction[],
  opts?: { reglages?: TresoReglages; today?: string },
): VirementFactorCandidat | null {
  return candidatsVirementFactor(inv, bank, opts)[0] ?? null;
}
