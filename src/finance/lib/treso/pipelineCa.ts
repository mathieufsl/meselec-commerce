/**
 * Encaissements manuels « pipeline » (futur business sans n° d'affaire) :
 * consommés par les factures du mois, et déduits de la projection d'activité
 * pour éviter le double comptage.
 *
 * Statut « hypothèse » uniquement : « probable » = saisie de pilotage à conserver
 * (sinon les factures / le CA projeté ERP les faisaient disparaître).
 */

import type { ClientInvoice, ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import type { EnveloppeLigne, EnveloppeMeta } from "@/finance/lib/treso/enveloppeAchats";
import { consommerEnveloppes } from "@/finance/lib/treso/enveloppeAchats";
import type { FluxCategorie, TresoFluxManuel } from "@/finance/lib/treso/types";

const CATEGORIES_CLIENT: FluxCategorie[] = ["marche_public", "prive", "sous_traitance"];

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function add(map: Map<string, number>, mois: string, montant: number) {
  if (!(montant > 0) || !mois) return;
  map.set(mois, round2((map.get(mois) ?? 0) + montant));
}

/**
 * Placeholder pipeline = entrée client en **hypothèse**.
 * « Probable » / « certain » restent affichés même si des factures existent le même mois.
 */
export function estPipelineCaManuel(
  m: Pick<TresoFluxManuel, "sens" | "categorie" | "statut">,
): boolean {
  if (m.sens !== "entree") return false;
  if (!CATEGORIES_CLIENT.includes(m.categorie)) return false;
  return m.statut === "hypothese";
}

/**
 * CA déjà « couvert » pour le mois : factures clients émises seulement.
 * Le CA projeté ERP émet ses propres flux (`caproj:`) : il ne doit pas aussi
 * manger les saisies manuelles du mois.
 */
export function caCouvertParMois(input: {
  invoices: ClientInvoice[];
  /** @deprecated Ignoré — conservé pour compat appelants. */
  projectedCaSnapshot?: ProjectedCaSnapshot | null;
  tvaRate?: number;
}): Map<string, number> {
  const out = new Map<string, number>();
  for (const inv of input.invoices) {
    const s = (inv.status || inv.statusLabel || "").toLowerCase();
    if (s === "cancelled" || s === "canceled" || s === "annule" || s === "annulée") continue;
    const mois = (inv.date || "").slice(0, 7);
    const ttc =
      inv.amountTtc ??
      (inv.amountHt != null ? inv.amountHt * (1 + (input.tvaRate ?? 0.2)) : 0);
    add(out, mois, ttc);
  }
  return out;
}

/** Total TTC des lignes pipeline prévues par mois (avant consommation). */
export function pipelinePrevuParMois(lignes: EnveloppeLigne[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lignes) add(out, l.mois, l.montantTtc);
  return out;
}

/** Répartit le CA couvert sur les manuels pipeline (plus gros d'abord). */
export function consommerPipelineCa(
  lignes: EnveloppeLigne[],
  couvertParMois: Map<string, number>,
): Map<string, EnveloppeMeta> {
  return consommerEnveloppes(lignes, {
    parMois: couvertParMois,
    horsParMois: new Map(),
  });
}

export function libellePipeline(meta: EnveloppeMeta, base: string): string {
  if (meta.engage <= 0.005) return base;
  return `${base} · reliquat pipeline`;
}

/** CA de projection restant après déduction des manuels pipeline du mois. */
export function caProjectionNet(
  estimationTtc: number,
  pipelinePrevuMois: number,
): number {
  return Math.max(0, round2(estimationTtc - pipelinePrevuMois));
}
