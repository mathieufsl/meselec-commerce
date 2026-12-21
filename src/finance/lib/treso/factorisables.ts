import { addDaysIso } from "@/finance/lib/treso/dates";
import type { TresoTimeline, TresoTension } from "@/finance/lib/treso/engine";
import type { TresoFlux, TresoReglages } from "@/finance/lib/treso/types";

export type FactorCandidat = {
  flux: TresoFlux;
  /** Date à laquelle le factor verserait l'avance si la facture était factorisée. */
  dateAvance: string;
  /** Avance brute (quotité × TTC) : consomme la ligne factor. */
  avanceBrute: number;
  /** Avance nette de commission et frais : ce qui arrive en banque. */
  avanceNette: number;
};

export type FactorPlan = {
  tension: TresoTension;
  /** Montant à trouver pour remonter au seuil au creux. */
  besoin: number;
  /** Marge restante sur la ligne factor au creux (plafond − encours). */
  margeLigne: number;
  /** Factures proposées, de la plus grosse avance à la plus petite. */
  selection: FactorCandidat[];
  /** Avance nette totale de la sélection (gain au creux). */
  gain: number;
  couvre: boolean;
  /** Toutes les factures qui remontent le creux si on les factorise. */
  nbEligibles: number;
};

/**
 * Date de versement du factor, mêmes règles que pushFactorReceipt : J+délai après facture
 * si encore à venir, sinon l'encaissement calculé de la facture (échéance ou report).
 */
function dateAvanceFactor(f: TresoFlux, r: TresoReglages, today: string): string {
  if (r.affacturageVersement === "facture" && f.dateFacture) {
    const d = addDaysIso(f.dateFacture, r.affacturageDelaiJours);
    if (d >= today) return d;
  }
  return f.dateOrigine < today ? today : f.dateOrigine;
}

/**
 * Factures clients Pennylane non factorisées qui, factorisées, apportent du cash
 * avant le creux du prochain point de tension alors que le client paierait après.
 * Sélection minimale pour remonter au seuil, plafonnée par la marge de la ligne factor.
 */
export function planFactorisation(
  flux: TresoFlux[],
  timeline: TresoTimeline,
  seuil: number,
  plafond: number,
  reglagesByCode: Record<string, TresoReglages>,
  today: string,
): FactorPlan | null {
  const tension = timeline.tensions[0];
  if (!tension) return null;
  const creux = tension.dateCreux;
  const idx = timeline.indexByDate.get(creux);
  const encours = idx != null ? (timeline.days[idx]?.encours ?? 0) : timeline.encoursJour;
  const margeLigne = Math.max(0, plafond - encours);
  const besoin = Math.max(0, seuil - tension.creux);

  const seen = new Set<string>();
  const eligibles: FactorCandidat[] = [];
  for (const f of flux) {
    if (f.source !== "facture_client" || f.sens !== "entree" || f.affacture) continue;
    if (f.statut === "realise" || f.statut === "hypothese") continue;
    if (f.date <= creux) continue;
    const r = reglagesByCode[f.societeCode];
    if (!r || seen.has(f.editId)) continue;
    const dateAvance = dateAvanceFactor(f, r, today);
    if (dateAvance > creux) continue;
    const ttc = f.resteDu ?? f.montant;
    const avanceBrute = ttc * r.affacturageQuotite;
    const avanceNette = avanceBrute - ttc * r.affacturageCommission - r.affacturageFraisFixes;
    if (!(avanceNette > 0.5)) continue;
    seen.add(f.editId);
    eligibles.push({ flux: f, dateAvance, avanceBrute, avanceNette });
  }
  eligibles.sort((a, b) => b.avanceNette - a.avanceNette);

  const selection: FactorCandidat[] = [];
  let gain = 0;
  let brut = 0;
  for (const c of eligibles) {
    if (gain >= besoin) break;
    if (brut + c.avanceBrute > margeLigne) continue;
    selection.push(c);
    gain += c.avanceNette;
    brut += c.avanceBrute;
  }

  return {
    tension,
    besoin,
    margeLigne,
    selection,
    gain,
    couvre: gain >= besoin,
    nbEligibles: eligibles.length,
  };
}
