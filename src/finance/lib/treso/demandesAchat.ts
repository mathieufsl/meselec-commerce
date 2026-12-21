/** Demandes d'achat ERP (Suivi) : sorties théoriques tant que la facture n'est pas dans Pennylane. */

import type { DemandeAchat, SupplierInvoice } from "@/finance/lib/dafTypes";
import { supplierDisplayName } from "@/finance/lib/supplierInvoiceState";
import { addDaysIso, diffDays, isValidIso, monthEndIso } from "@/finance/lib/treso/dates";
import type { FluxStatut } from "@/finance/lib/treso/types";

/** Réponse de l'endpoint demandes-achat (daf-bridge Suivi). */
export type SuiviDemandesAchat = {
  demandes?: Array<{
    id: string;
    workflow_statut: string;
    date_demande: string;
    date_livraison_prevue: string | null;
    bdc_emis_at: string | null;
    bdc_numero: string | null;
    montant_estime: number | string;
    montant_ht_estime: number | string | null;
    devise: string | null;
    libelle: string | null;
    categorie_analytique: string | null;
    fournisseur: string | null;
    pennylane_supplier_id: string | null;
    chantier: string | null;
  }>;
};

/** Écart de montant toléré pour reconnaître la facture Pennylane d'une demande. */
const TOLERANCE_MONTANT = 0.01;
/** Reste sous lequel une demande est considérée comme facturée. */
const RESTE_MIN = 1;
/** Une facture globale peut arriver jusqu'à ce délai après la facture théorique. */
const FENETRE_FACTURE_JOURS = 62;
/** Au-delà, une demande sans facture est abandonnée (même seuil que les créances écartées). */
const RETARD_MAX_JOURS = 180;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function mapSuiviDemandesAchat(
  payload: SuiviDemandesAchat | null | undefined,
): DemandeAchat[] {
  return (payload?.demandes ?? []).flatMap((d) => {
    const montantTtc = Number(d.montant_estime);
    // Les montants du prévisionnel sont en euros : pas de conversion d'une autre devise.
    if (!(montantTtc > 0) || (d.devise && d.devise !== "EUR")) return [];
    const ht = d.montant_ht_estime == null ? Number.NaN : Number(d.montant_ht_estime);
    return [
      {
        id: d.id,
        statut: d.workflow_statut,
        dateDemande: d.date_demande.slice(0, 10),
        dateLivraison: d.date_livraison_prevue?.slice(0, 10),
        dateBdc: d.bdc_emis_at?.slice(0, 10),
        numeroBdc: d.bdc_numero ?? undefined,
        montantTtc,
        montantHt: ht > 0 ? ht : round2(montantTtc / 1.2),
        libelle: d.libelle ?? undefined,
        categorie: d.categorie_analytique ?? undefined,
        fournisseur: d.fournisseur ?? undefined,
        pennylaneSupplierId: d.pennylane_supplier_id ?? undefined,
        chantier: d.chantier ?? undefined,
      },
    ];
  });
}

export type FusionDemandes = {
  demandes: DemandeAchat[];
  ajoutees: number;
  modifiees: number;
  retirees: number;
};

/**
 * Resynchro : les demandes déjà récupérées et inchangées dans l'ERP sont gardées telles quelles ;
 * seules les nouvelles, les modifiées et celles sorties de l'ERP (facture liée, annulée…) bougent.
 */
export function fusionnerDemandesAchat(
  avant: DemandeAchat[] | undefined,
  recues: DemandeAchat[],
): FusionDemandes {
  const parId = new Map((avant ?? []).map((d) => [d.id, d]));
  let ajoutees = 0;
  let modifiees = 0;
  const demandes = recues.map((d) => {
    const ancienne = parId.get(d.id);
    parId.delete(d.id);
    if (!ancienne) {
      ajoutees++;
      return d;
    }
    if (JSON.stringify(ancienne) === JSON.stringify(d)) return ancienne;
    modifiees++;
    return d;
  });
  return { demandes, ajoutees, modifiees, retirees: parId.size };
}

/** 30 jours fin de mois : date + 30 jours, puis dernier jour du mois atteint. */
export function echeance30Fdm(dateFacture: string): string {
  return monthEndIso(addDaysIso(dateFacture, 30));
}

/** Date de facture théorique : à la livraison, sinon à l'émission du BDC, sinon à la demande. */
export function dateFactureTheorique(d: DemandeAchat): string {
  if (isValidIso(d.dateLivraison)) return d.dateLivraison;
  if (isValidIso(d.dateBdc)) return d.dateBdc;
  return d.dateDemande;
}

export function statutDemandeAchat(d: DemandeAchat): FluxStatut {
  return d.statut === "en_attente_validation" ? "hypothese" : "probable";
}

function normNom(s: string | undefined): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Racines trop banales pour un rapprochement souple (LACROIXCITY ↔ LACROIX SMART…). */
const RACINES_BANALES = new Set([
  "france",
  "groupe",
  "holding",
  "services",
  "industrie",
  "industries",
  "distribution",
  "distrib",
  "solutions",
  "systeme",
  "systemes",
  "electric",
  "electri",
  "electro",
]);

const RACINE_MIN = 6;

/**
 * Noms fournisseurs proches : inclusion stricte, ou racine significative partagée
 * (ex. LACROIXCITY ↔ LACROIX SMART LIGHTING).
 */
export function nomsFournisseurProches(
  nomA: string | undefined,
  nomB: string | undefined,
): boolean {
  const a = normNom(nomA);
  const b = normNom(nomB);
  if (!(a.length > 2 && b.length > 2)) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  for (let n = Math.min(short.length, 12); n >= RACINE_MIN; n--) {
    const stem = short.slice(0, n);
    if (RACINES_BANALES.has(stem)) continue;
    if (long.includes(stem)) return true;
  }
  return false;
}

function memeFournisseur(d: DemandeAchat, inv: SupplierInvoice): boolean {
  // L'id Pennylane de Suivi (UUID) n'a pas le format des factures (numérique) : le nom tranche.
  if (d.pennylaneSupplierId && d.pennylaneSupplierId === inv.supplierId) return true;
  return nomsFournisseurProches(d.fournisseur, supplierDisplayName(inv));
}

/** Inclusion / id seulement — pas de racine souple (évite de fusionner deux fournisseurs distincts). */
function memeFournisseurStrict(d: DemandeAchat, inv: SupplierInvoice): boolean {
  if (d.pennylaneSupplierId && d.pennylaneSupplierId === inv.supplierId) return true;
  const a = normNom(d.fournisseur);
  const b = normNom(supplierDisplayName(inv));
  return a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a));
}

function montantProche(a: number, b: number): boolean {
  return a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) < TOLERANCE_MONTANT;
}

/** Tolérance large pour signaler un doublon suspect (DA + facture) en fiabilité. */
export function montantsSuspectsDoublon(a: number, b: number): boolean {
  return a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) < 0.1;
}

export type DemandeProjetee = {
  demande: DemandeAchat;
  echeance: string;
  /** Part de la demande pas encore couverte par une facture Pennylane. */
  montantTtc: number;
  montantHt: number;
  /** Jours depuis l'échéance théorique sans facture reçue (0 si pas encore échue). */
  joursRetard: number;
};

/**
 * Demandes dont la sortie reste à prévoir, pour la seule part pas encore facturée.
 *
 * - Facture de même montant, même fournisseur, émise depuis la demande : la demande est soldée.
 * - Sinon les factures du fournisseur émises entre la demande et deux mois après la facture
 *   théorique soldent ses demandes, les plus anciennes d'abord : une facture globale (YESS,
 *   relevé mensuel Loxam) couvre ainsi plusieurs demandes.
 * - Une demande échue sans facture est gardée (raté possible) avec ses jours de retard,
 *   jusqu'à 180 j après l'échéance théorique.
 */
export function demandesAProjeter(
  demandes: DemandeAchat[],
  factures: SupplierInvoice[],
  today: string,
): DemandeProjetee[] {
  const parDate = demandes
    .map((demande) => {
      const dateFacture = dateFactureTheorique(demande);
      return { demande, dateFacture, echeance: echeance30Fdm(dateFacture) };
    })
    .sort((a, b) => a.demande.dateDemande.localeCompare(b.demande.dateDemande));

  // Montant TTC encore disponible sur chaque facture, les plus anciennes consommées d'abord.
  const dispo = new Map<SupplierInvoice, number>();
  for (const inv of [...factures].sort((a, b) => (a.date || "").localeCompare(b.date || ""))) {
    if ((inv.amountTtc ?? 0) > 0) dispo.set(inv, inv.amountTtc ?? 0);
  }

  // Même montant : rapprochement souple (LACROIXCITY ↔ LACROIX SMART…).
  const restantes: typeof parDate = [];
  for (const x of parDate) {
    const d = x.demande;
    const facture = [...dispo.keys()].find(
      (inv) =>
        dispo.get(inv) === inv.amountTtc &&
        (inv.date || "") >= d.dateDemande &&
        memeFournisseur(d, inv) &&
        (montantProche(d.montantTtc, inv.amountTtc ?? 0) ||
          montantProche(d.montantHt, inv.amountHt ?? 0)),
    );
    if (facture) dispo.delete(facture);
    else restantes.push(x);
  }

  // Facture globale / relevé : uniquement inclusion stricte du nom (pas la racine souple).
  const out: DemandeProjetee[] = [];
  for (const { demande: d, dateFacture, echeance } of restantes) {
    const limite = addDaysIso(dateFacture, FENETRE_FACTURE_JOURS);
    let reste = d.montantTtc;
    for (const [inv, montant] of dispo) {
      if (reste <= 0) break;
      const date = inv.date || "";
      if (date < d.dateDemande || date > limite || !memeFournisseurStrict(d, inv)) continue;
      const pris = Math.min(montant, reste);
      reste -= pris;
      if (montant - pris > 0) dispo.set(inv, montant - pris);
      else dispo.delete(inv);
    }
    if (reste < RESTE_MIN) continue;
    const joursRetard = Math.max(0, diffDays(today, echeance));
    if (joursRetard > RETARD_MAX_JOURS) continue;
    const part = reste / d.montantTtc;
    out.push({
      demande: d,
      echeance,
      montantTtc: round2(reste),
      montantHt: round2(Math.min(d.montantHt, d.montantTtc) * part),
      joursRetard,
    });
  }
  return out;
}
