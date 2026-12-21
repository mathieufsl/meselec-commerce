/** Suivi recouvrement clients : banque vs factor, qui relancer, montants à nous. */

import type { ClientInvoice } from "@/finance/lib/dafTypes";
import { clientAffacture, modeleFactureFactor } from "@/finance/lib/treso/engine";
import { getTresoEntite } from "@/finance/lib/treso/tresoStore";
import { DEFAULT_TRESO_REGLAGES, type TresoReglages } from "@/finance/lib/treso/types";
import { addDaysIso, isoToday, isValidIso } from "@/finance/lib/treso/dates";

export type ModeEncaissement = "banque" | "factor";

/** Statut métier (pas le statut Pennylane brut). */
export type StatutRecouvrement =
  | "soldee"
  | "a_venir"
  | "en_retard_client"
  | "a_deposer_factor"
  | "partiel_factor"
  | "retenue_a_liberer"
  | "a_relancer_factor";

export type VueRecouvrement = {
  inv: ClientInvoice;
  mode: ModeEncaissement;
  statut: StatutRecouvrement;
  label: string;
  toneClass: string;
  /** Qui relancer pour débloquer le cash. */
  relancer: "client" | "factor" | null;
  totalTtc: number;
  /** Reste Pennylane (souvent 20 % si factor déjà avancé). */
  restePennylane: number;
  /** Déjà encaissé (nous) — approx. si factorCollected absent. */
  dejaEncaisse: number;
  /** Encore à encaisser par nous (direct ou libération factor). */
  aEncaisserNous: number;
  /** Retenue factor théorique (20 %). */
  retenueTheorique: number;
  /** Avance factor théorique (~80 % TTC). */
  avanceTheorique: number;
  /** Avance factor considérée reçue (Pennylane partiel ou override app). */
  avanceFactorRecue: boolean;
  /** Dépôt chez le factor validé dans l'app (ISO date ou null). */
  depotFactorLe: string | null;
  /** Date prévue de l'avance une fois le dépôt validé (dépôt + délai). */
  dateAvanceEstimee: string | null;
  echeance: string | null;
  dateLiberationEstimee: string | null;
  joursRetardEcheance: number;
};

export const STATUT_RECOUVREMENT_LABEL: Record<StatutRecouvrement, string> = {
  soldee: "Soldée",
  a_venir: "À venir",
  en_retard_client: "À relancer — client",
  a_deposer_factor: "À déposer — factor",
  partiel_factor: "Partiel factor",
  retenue_a_liberer: "Retenue à libérer",
  a_relancer_factor: "À relancer — factor",
};

export const STATUT_RECOUVREMENT_TONE: Record<StatutRecouvrement, string> = {
  soldee: "bg-success-subtle text-success",
  a_venir: "bg-info-subtle text-info",
  en_retard_client: "bg-error-subtle text-error",
  a_deposer_factor: "bg-warning-subtle text-warning",
  partiel_factor: "bg-primary/10 text-primary",
  retenue_a_liberer: "bg-warning-subtle text-warning",
  a_relancer_factor: "bg-warning-subtle text-warning",
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function reglagesPour(inv: ClientInvoice): TresoReglages {
  const code = inv.societeCode || (inv.id.includes(":") ? inv.id.split(":")[0] : "MESELEC");
  try {
    return getTresoEntite(code ?? "MESELEC").reglages;
  } catch {
    return DEFAULT_TRESO_REGLAGES;
  }
}

/**
 * Reste ≈ 20 % du TTC après paiement partiel : signature typique de l'avance factor
 * (Pennylane n'expose pas le flag « factored » en API).
 */
function resteRessembleRetenueFactor(inv: ClientInvoice, quotite = 0.8): boolean {
  const total = Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
  if (!(total > 0)) return false;
  const reste = restePennylaneBrut(inv);
  if (!(reste > 0.5)) return false;
  const retenue = total * (1 - quotite);
  return reste <= retenue * 1.2 + 1;
}

export function modeEncaissement(
  inv: ClientInvoice,
  r?: TresoReglages,
  force?: ModeEncaissement | null,
): ModeEncaissement {
  if (force === "banque" || force === "factor") return force;
  if (inv.factored) return "factor";
  const reglages = r ?? reglagesPour(inv);
  // Modèle de facture Pennylane dédié factor (ex. MESELEC 714536).
  if (modeleFactureFactor(inv, reglages)) return "factor";
  if (clientAffacture(inv.client, reglages)) return "factor";
  // Sync Pennylane : pas de champ factor → on déduit du reste (garantie ~20 %).
  const quotite = reglages.affacturageQuotite > 0 ? reglages.affacturageQuotite : 0.8;
  if (
    (estPartiel(inv) || (inv.factorCollected != null && inv.factorCollected > 0)) &&
    resteRessembleRetenueFactor(inv, quotite)
  ) {
    return "factor";
  }
  return "banque";
}

function statusKey(inv: ClientInvoice): string {
  return (inv.status || "").toLowerCase();
}

function estPaye(inv: ClientInvoice): boolean {
  const s = statusKey(inv);
  return s === "paye" || s === "paid";
}

function estPartiel(inv: ClientInvoice): boolean {
  const s = statusKey(inv);
  return s === "paye_partiel" || s === "partially_paid" || s === "garantie";
}

/** Reste ouvert Pennylane (TTC si remaining absent). */
function restePennylaneBrut(inv: ClientInvoice): number {
  if (estPaye(inv)) return 0;
  if (inv.remainingAmountTtc != null && Number.isFinite(inv.remainingAmountTtc)) {
    return Math.max(0, inv.remainingAmountTtc);
  }
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

/**
 * Montant « dehors » d'une vue : retard + retenue factor, hors à venir.
 * Source unique app (Pennylane + réglages + overrides) — pas Excel.
 */
export function montantDehors(v: VueRecouvrement): number {
  if (v.statut === "soldee" || v.statut === "a_venir") return 0;
  return round2(Math.max(0, v.aEncaisserNous));
}

/**
 * Vue recouvrement d'une facture.
 * Factor : « en retard » Pennylane ne veut pas dire « à relancer le client » —
 * souvent il ne reste que la retenue (20 %) à libérer par le factor.
 */
export function vueRecouvrement(
  inv: ClientInvoice,
  opts?: {
    today?: string;
    forceMode?: ModeEncaissement | null;
    /** Override app : avance 80 % déjà reçue → ne garder que la retenue. */
    avanceFactorRecue?: boolean;
    /** Date ISO du dépôt factor validé dans l'app. */
    depotFactorLe?: string | null;
    reglages?: TresoReglages;
  },
): VueRecouvrement {
  const today = opts?.today ?? isoToday();
  const r = opts?.reglages ?? reglagesPour(inv);
  const mode = modeEncaissement(inv, r, opts?.forceMode);
  const totalTtc = Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
  const resteBrut = restePennylaneBrut(inv);
  const quotite = r.affacturageQuotite > 0 ? r.affacturageQuotite : 0.8;
  const retenueTheorique = round2(totalTtc * (1 - quotite));
  const avanceTheorique = round2(totalTtc * quotite);
  const depotFactorLe =
    opts?.depotFactorLe && isValidIso(opts.depotFactorLe)
      ? opts.depotFactorLe.slice(0, 10)
      : null;

  const partiel = estPartiel(inv);
  const resteRessembleRetenue =
    totalTtc > 0 && resteBrut > 0.5 && resteBrut <= retenueTheorique * 1.2 + 1;
  const avanceDetectee =
    Boolean(opts?.avanceFactorRecue) ||
    partiel ||
    (inv.factorCollected != null && inv.factorCollected >= avanceTheorique * 0.85) ||
    (mode === "factor" && resteRessembleRetenue);

  let dejaEncaisse = 0;
  let aEncaisserNous = round2(resteBrut);

  if (mode === "factor" && avanceDetectee && totalTtc > 0) {
    // Avance reçue : dehors = retenue (même si Pennylane affiche encore le TTC entier).
    if (resteRessembleRetenue || partiel) {
      aEncaisserNous = round2(Math.min(resteBrut, retenueTheorique || resteBrut));
    } else {
      aEncaisserNous = retenueTheorique;
    }
    dejaEncaisse = round2(Math.max(0, totalTtc - aEncaisserNous));
  } else if (inv.factorCollected != null && inv.factorCollected > 0) {
    dejaEncaisse = round2(inv.factorCollected);
    aEncaisserNous = round2(Math.max(0, totalTtc - dejaEncaisse));
  } else if (mode === "banque" && totalTtc > 0) {
    dejaEncaisse = round2(Math.max(0, totalTtc - resteBrut));
  }

  if (estPaye(inv) || aEncaisserNous <= 0.5) {
    aEncaisserNous = 0;
  }

  const echeance =
    inv.dueDate && isValidIso(inv.dueDate)
      ? inv.dueDate.slice(0, 10)
      : inv.date && isValidIso(inv.date)
        ? inv.date.slice(0, 10)
        : null;
  const joursRetardEcheance =
    echeance && echeance < today
      ? Math.max(0, Math.round((Date.parse(today) - Date.parse(echeance)) / 86_400_000))
      : 0;

  let dateAvanceEstimee: string | null = null;
  let dateLiberationEstimee: string | null = null;
  if (mode === "factor") {
    // Dépôt validé → avance à J+délai ; sinon échéance / date facture (prévisionnel classique).
    if (depotFactorLe) {
      dateAvanceEstimee = addDaysIso(depotFactorLe, r.affacturageDelaiJours);
    } else if (r.affacturageVersement === "facture" && inv.date && isValidIso(inv.date)) {
      dateAvanceEstimee = addDaysIso(inv.date.slice(0, 10), r.affacturageDelaiJours);
    } else {
      dateAvanceEstimee = echeance;
    }
    if (dateAvanceEstimee) {
      dateLiberationEstimee = addDaysIso(dateAvanceEstimee, r.affacturageLiberationJours);
    }
  }

  let statut: StatutRecouvrement;
  let relancer: VueRecouvrement["relancer"] = null;

  if (aEncaisserNous <= 0.5) {
    statut = "soldee";
  } else if (mode === "factor") {
    if (avanceDetectee) {
      const libereeEnRetard =
        dateLiberationEstimee != null && dateLiberationEstimee < today && joursRetardEcheance > 0;
      if (libereeEnRetard || joursRetardEcheance > 30) {
        statut = "a_relancer_factor";
        relancer = "factor";
      } else if (dateLiberationEstimee && dateLiberationEstimee <= addDaysIso(today, 14)) {
        statut = "retenue_a_liberer";
        relancer = "factor";
      } else {
        statut = "partiel_factor";
        relancer = "factor";
      }
    } else if (!depotFactorLe) {
      // Factorisée mais pas encore validée comme déposée chez le factor.
      statut = "a_deposer_factor";
      relancer = "factor";
    } else if (echeance && echeance < today) {
      statut = "partiel_factor";
      relancer = "factor";
    } else {
      statut = "a_venir";
    }
  } else if (echeance && echeance < today) {
    statut = "en_retard_client";
    relancer = "client";
  } else {
    statut = "a_venir";
  }

  return {
    inv,
    mode,
    statut,
    label: STATUT_RECOUVREMENT_LABEL[statut],
    toneClass: STATUT_RECOUVREMENT_TONE[statut],
    relancer,
    totalTtc: round2(totalTtc),
    restePennylane: round2(resteBrut),
    dejaEncaisse,
    aEncaisserNous,
    retenueTheorique,
    avanceTheorique,
    avanceFactorRecue: avanceDetectee && mode === "factor",
    depotFactorLe,
    dateAvanceEstimee,
    echeance,
    dateLiberationEstimee,
    joursRetardEcheance,
  };
}

export type KpisRecouvrement = {
  /** Dehors = retard client + retenue / partiel factor (hors à venir). */
  dehors: number;
  nbDehors: number;
  /** Somme des restes ouverts (y compris à venir). */
  aEncaisserNous: number;
  nbOuvertes: number;
  aRelancerClient: number;
  nbRelancerClient: number;
  retenueFactor: number;
  nbRetenueFactor: number;
  /** Factorisées, avance pas reçue, dépôt pas encore validé. */
  aDeposerFactor: number;
  nbADeposerFactor: number;
  aVenir: number;
  nbAVenir: number;
  partielFactor: number;
  nbPartielFactor: number;
};

export function kpisRecouvrement(vues: VueRecouvrement[]): KpisRecouvrement {
  const k: KpisRecouvrement = {
    dehors: 0,
    nbDehors: 0,
    aEncaisserNous: 0,
    nbOuvertes: 0,
    aRelancerClient: 0,
    nbRelancerClient: 0,
    retenueFactor: 0,
    nbRetenueFactor: 0,
    aDeposerFactor: 0,
    nbADeposerFactor: 0,
    aVenir: 0,
    nbAVenir: 0,
    partielFactor: 0,
    nbPartielFactor: 0,
  };
  for (const v of vues) {
    const dehorsLigne = montantDehors(v);
    if (dehorsLigne > 0.5) {
      k.dehors += dehorsLigne;
      k.nbDehors += 1;
    }
    if (v.aEncaisserNous <= 0.5) continue;
    k.aEncaisserNous += v.aEncaisserNous;
    k.nbOuvertes += 1;
    if (v.statut === "en_retard_client") {
      k.aRelancerClient += v.aEncaisserNous;
      k.nbRelancerClient += 1;
    } else if (v.statut === "a_deposer_factor") {
      k.aDeposerFactor += v.aEncaisserNous;
      k.nbADeposerFactor += 1;
    } else if (
      v.statut === "retenue_a_liberer" ||
      v.statut === "a_relancer_factor" ||
      v.statut === "partiel_factor"
    ) {
      // Carte « Retenue factor » = tout le cash encore chez le factor (partiel + retenue).
      k.retenueFactor += v.aEncaisserNous;
      k.nbRetenueFactor += 1;
      if (v.statut === "partiel_factor") {
        k.partielFactor += v.aEncaisserNous;
        k.nbPartielFactor += 1;
      }
    } else if (v.statut === "a_venir") {
      k.aVenir += v.aEncaisserNous;
      k.nbAVenir += 1;
    }
  }
  for (const key of Object.keys(k) as (keyof KpisRecouvrement)[]) {
    if (typeof k[key] === "number" && key.startsWith("nb") === false) {
      (k as Record<string, number>)[key] = round2(k[key] as number);
    }
  }
  return k;
}
