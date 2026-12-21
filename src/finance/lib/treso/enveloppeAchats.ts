import type { DemandeAchat, SupplierInvoice } from "@/finance/lib/dafTypes";
import { dateFactureTheorique, demandesAProjeter } from "@/finance/lib/treso/demandesAchat";
import type { FluxCategorie, TresoFluxManuel } from "@/finance/lib/treso/types";
import { supplierDisplayName } from "@/finance/lib/supplierInvoiceState";

export type EnveloppeMeta = {
  /** Montant TTC de la ligne budget avant consommation. */
  prevu: number;
  /** Part de cette ligne mangée par DA / factures du mois. */
  engage: number;
  /** Reliquat encore affiché en F. */
  reste: number;
  /** DA / factures du mois marquées hors enveloppe (s'ajoutent au budget). */
  horsBudget: number;
  /** Engagé total du mois (toutes enveloppes confondues). */
  engageMois: number;
  /** Total des enveloppes du mois. */
  prevuMois: number;
};

export function estCategorieAchats(c: FluxCategorie): boolean {
  return c === "fournisseurs" || c === "sous_traitants";
}

/**
 * Ligne budget générique (Excel F / saisie hypothèse) : consommée par le détail DA / factures.
 * Override possible via `enveloppes[id]` dans les réglages.
 */
export function estEnveloppeManuel(
  m: Pick<TresoFluxManuel, "id" | "sens" | "categorie" | "statut">,
  enveloppes?: Record<string, boolean> | undefined,
): boolean {
  if (m.sens !== "sortie" || !estCategorieAchats(m.categorie)) return false;
  if (enveloppes && Object.prototype.hasOwnProperty.call(enveloppes, m.id)) {
    return Boolean(enveloppes[m.id]);
  }
  return m.statut === "hypothese" || m.statut === "probable";
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function add(map: Map<string, number>, mois: string, montant: number) {
  if (!(montant > 0) || !mois) return;
  map.set(mois, round2((map.get(mois) ?? 0) + montant));
}

export type AchatsEngages = {
  /** Consomme les enveloppes du mois. */
  parMois: Map<string, number>;
  /** Hors enveloppe : s'ajoute au budget (ne réduit pas le reliquat). */
  horsParMois: Map<string, number>;
};

/**
 * Engagements achats du mois (date de facture / facture théorique DA).
 * Les DA déjà couvertes par une facture Pennylane sont exclues (demandesAProjeter).
 */
export function achatsEngagesParMois(input: {
  code: string;
  demandesAchat: DemandeAchat[];
  supplierInvoices: SupplierInvoice[];
  today: string;
  horsEnveloppe?: Record<string, boolean> | undefined;
  /** Flux masqués dans le prévisionnel : exclus de la consommation. */
  supprimes?: Record<string, { supprime?: boolean | undefined }> | undefined;
  /** Factures déjà émises en flux (ouvertes + préparées). */
  facturesOuvertes: Array<{
    id: string;
    dateFacture: string | undefined;
    montantTtc: number;
    categorie: FluxCategorie;
  }>;
}): AchatsEngages {
  const horsIds = input.horsEnveloppe ?? {};
  const parMois = new Map<string, number>();
  const horsParMois = new Map<string, number>();
  const vivant = (id: string) => !input.supprimes?.[id]?.supprime;

  for (const { demande: d, montantTtc } of demandesAProjeter(
    input.demandesAchat,
    input.supplierInvoices,
    input.today,
  )) {
    const id = `da:${input.code}:${d.id}`;
    if (!vivant(id)) continue;
    const mois = dateFactureTheorique(d).slice(0, 7);
    if (horsIds[id]) add(horsParMois, mois, montantTtc);
    else add(parMois, mois, montantTtc);
  }

  for (const f of input.facturesOuvertes) {
    if (!vivant(f.id) || !estCategorieAchats(f.categorie)) continue;
    const mois = (f.dateFacture || "").slice(0, 7);
    if (horsIds[f.id]) add(horsParMois, mois, f.montantTtc);
    else add(parMois, mois, f.montantTtc);
  }

  return { parMois, horsParMois };
}

export type EnveloppeLigne = {
  key: string;
  mois: string;
  montantTtc: number;
};

/**
 * Répartit l'engagé du mois sur les enveloppes (plus grosses d'abord) :
 * chaque ligne ne garde que son reliquat.
 */
export function consommerEnveloppes(
  lignes: EnveloppeLigne[],
  engages: AchatsEngages,
): Map<string, EnveloppeMeta> {
  const byMois = new Map<string, EnveloppeLigne[]>();
  for (const l of lignes) {
    const arr = byMois.get(l.mois) ?? [];
    arr.push(l);
    byMois.set(l.mois, arr);
  }

  const out = new Map<string, EnveloppeMeta>();
  for (const [mois, list] of byMois) {
    const prevuMois = round2(list.reduce((s, l) => s + l.montantTtc, 0));
    const engageMois = engages.parMois.get(mois) ?? 0;
    const horsBudget = engages.horsParMois.get(mois) ?? 0;
    let resteEngage = engageMois;
    const ordered = [...list].sort(
      (a, b) => b.montantTtc - a.montantTtc || a.key.localeCompare(b.key),
    );
    for (const l of ordered) {
      const pris = Math.min(l.montantTtc, Math.max(0, resteEngage));
      resteEngage = round2(resteEngage - pris);
      const reste = round2(l.montantTtc - pris);
      out.set(l.key, {
        prevu: l.montantTtc,
        engage: round2(pris),
        reste,
        horsBudget,
        engageMois,
        prevuMois,
      });
    }
  }
  return out;
}

/** Libellé court pour la frise : le détail est dans le panneau (`enveloppe`). */
export function libelleEnveloppe(meta: EnveloppeMeta, base: string): string {
  if (meta.engage <= 0.005) return base;
  return `${base} · reliquat enveloppe`;
}

/** Aide au debug / tests : résumé d'un mois. */
export function resumeEnveloppeMois(
  meta: EnveloppeMeta | undefined,
): { prevu: number; engage: number; reste: number; horsBudget: number; total: number } | null {
  if (!meta) return null;
  const reste = meta.reste;
  return {
    prevu: meta.prevuMois,
    engage: meta.engageMois,
    reste,
    horsBudget: meta.horsBudget,
    total: round2(meta.engageMois + reste + meta.horsBudget),
  };
}

/** Catégorie achats d'une facture fournisseur (alignée moteur). */
export function categorieFactureFournisseur(inv: SupplierInvoice): FluxCategorie {
  const acct = inv.accountNumber || "";
  const label = `${inv.accountLabel || ""} ${inv.label || ""} ${supplierDisplayName(inv)}`;
  if (/^60(4|5)|^611/.test(acct) || /sous.?trait/i.test(label)) return "sous_traitants";
  return "fournisseurs";
}
