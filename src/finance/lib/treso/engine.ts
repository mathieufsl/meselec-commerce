import {
  associerComptesSalaries,
  compteDuVirement,
  comptesSalaries,
  jetonsCommuns,
  jetonsNom,
} from "@/finance/lib/treso/comptesSalaries";
import type { ClientInvoice, DafStore } from "@/finance/lib/dafTypes";
import { supplierDisplayName, supplierPayables } from "@/finance/lib/supplierInvoiceState";
import { etatPaiementsFournisseurs } from "@/finance/lib/treso/paiementsPrepares";
import { appliquerRepartitions } from "@/finance/lib/treso/repartitions";
import {
  buildSocialEngine,
  forecastNetForMonth,
  type SocialMonthBreakdown,
} from "@/finance/lib/socialEngine";
import {
  addDaysIso,
  addMonthsIso,
  diffDays,
  isValidIso,
  maxIso,
  monthEndIso,
  monthStartIso,
} from "@/finance/lib/treso/dates";
import {
  demandesAProjeter,
  statutDemandeAchat,
} from "@/finance/lib/treso/demandesAchat";
import {
  achatsEngagesParMois,
  categorieFactureFournisseur,
  consommerEnveloppes,
  estEnveloppeManuel,
  libelleEnveloppe,
  type EnveloppeLigne,
} from "@/finance/lib/treso/enveloppeAchats";
import {
  affactureCaProjete,
  caProjetePourProjection,
  couvrirCaProjeteParFactures,
  dateEncaissementCaProjete,
  fluxIdCaProjete,
  montantTtcCaProjete,
} from "@/finance/lib/treso/caProjete";
import {
  fluxIdPipelineAffaire,
  pipelineAffairesAEmettre,
  ttcPipelineAffaire,
} from "@/finance/lib/treso/pipelineAffaires";
import { buildProjectPilotageRows } from "@/finance/lib/projectedCa";
import {
  caCouvertParMois,
  caProjectionNet,
  consommerPipelineCa,
  estPipelineCaManuel,
  libellePipeline,
  pipelinePrevuParMois,
} from "@/finance/lib/treso/pipelineCa";
import {
  DEFAULT_TRESO_REGLAGES,
  type CompteReserve,
  type Echeancier,
  type FluxCategorie,
  type FluxStatut,
  type ScenarioParams,
  type TresoFlux,
  type TresoFluxAjustement,
  type TresoFluxManuel,
  type TresoReglages,
  type TypeClient,
} from "@/finance/lib/treso/types";

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

const PUBLIC_RE =
  /\b(mairie|ville d|ville de|commune|departement|département|conseil (general|départemental|departemental|regional|régional)|region|région|oph|opac|office public|habitat|hlm|syndicat|sipperec|sigeif|sdesm|smde|epa|epic|ministere|ministère|prefecture|préfecture|universite|université|lycee|lycée|college|collège|chu|ap-hp|aphp|sncf|ratp|grand paris|metropole|métropole|agglo|communaute|communauté|le bourget|paris habitat)\b/i;

/** Majors / intégrateurs qui sous-traitent le lot électricité. */
const SOUS_TRAITANCE_RE =
  /\b(eiffage|ineo|spie|vinci|cegelec|citelum|dalkia|bouygues|axians|engie|equans|eri\b|eri -|bentin|satelec|derichebourg|sobeca|eurovia|colas|teriđeal|terideal|segex|elexiyom|comelec|saytel|snef|santerne|omexom|fayat|sogetrel|circet|constructys|eclatec|excellence tp|grb construction|batiq|immobat|e\.g\.t\.s|egts|ham vert|prunevieille|atelier orwel)\b/i;

export function classifyClient(name: string | undefined, reglages: TresoReglages): TypeClient {
  const n = (name ?? "").trim();
  const forced = reglages.typesClients[n];
  if (forced) return forced;
  if (!n) return "prive";
  if (PUBLIC_RE.test(n)) return "public";
  if (SOUS_TRAITANCE_RE.test(n)) return "sous_traitance";
  return "prive";
}

function normClient(n: string): string {
  return n
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .trim();
}

/** Client affacturé : uniquement via réglages tréso (clients affacturés). */
export function clientAffacture(name: string | undefined, r: TresoReglages): boolean {
  const n = (name ?? "").trim();
  if (!n) return false;
  const forced = r.clientsAffactures[n];
  if (forced != null) return forced;
  const norm = normClient(n);
  for (const [k, v] of Object.entries(r.clientsAffactures)) {
    if (normClient(k) === norm) return v;
  }
  return false;
}

/** Facture émise avec un modèle Pennylane marqué factor (réglages). */
export function modeleFactureFactor(
  inv: { invoiceTemplateId?: number | null },
  r: TresoReglages,
): boolean {
  const id = inv.invoiceTemplateId;
  if (id == null || !Number.isFinite(id)) return false;
  return (r.modelesFactureFactor ?? []).includes(id);
}

export function categorieForTypeClient(type: TypeClient): FluxCategorie {
  if (type === "public") return "marche_public";
  if (type === "sous_traitance") return "sous_traitance";
  return "prive";
}

export function delaiForType(type: TypeClient, r: TresoReglages): number {
  if (type === "public") return r.delaiPublicJours;
  if (type === "sous_traitance") return r.delaiSousTraitanceJours;
  return r.delaiPriveJours;
}

/* ---------------- Compte de réserve ---------------- */

function motsReserve(texte: string): string[] {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

/** Libellé bancaire d'un virement avec le compte de réserve (tous les mots du nom, au préfixe). */
export function estVirementReserve(reserve: CompteReserve | null | undefined, label: string) {
  if (!reserve?.nom) return false;
  const cibles = motsReserve(reserve.nom).map((t) => t.slice(0, 6));
  if (!cibles.length) return false;
  const mots = motsReserve(label);
  return cibles.every((c) => mots.some((m) => m.startsWith(c)));
}

export type ReserveMouvement = {
  date: string;
  amount: number;
  label: string;
  /** Impact sur la réserve (= −montant banque). */
  delta: number;
  soldeApres: number;
};

export type DetailReserve = {
  nom: string;
  soldeSaisi: number;
  soldeDate: string;
  mouvements: ReserveMouvement[];
  /** Total mis à l'abri depuis la date (sorties banque). */
  partis: number;
  /** Total réinjecté depuis la date (entrées banque). */
  revenus: number;
  solde: number;
};

/**
 * Solde du compte de réserve à aujourd'hui : solde saisi, plus ce qui y est parti
 * depuis, moins ce qui en est revenu.
 */
export function soldeReserve(e: EntiteInput, today: string): number {
  return detailReserve(e, today)?.solde ?? 0;
}

/** Détail du calcul réserve (point saisi + chaque virement interne). */
export function detailReserve(e: EntiteInput, today: string): DetailReserve | null {
  const r = e.reglages.reserve;
  if (!r?.nom) return null;
  let solde = r.solde;
  const mouvements: ReserveMouvement[] = [];
  const txs = [...(e.store.bankTransactions ?? [])].sort((a, b) =>
    (a.date || "").localeCompare(b.date || ""),
  );
  for (const tx of txs) {
    const d = (tx.date || "").slice(0, 10);
    if (d <= r.soldeDate || d > today || !estVirementReserve(r, tx.label || "")) continue;
    const delta = -tx.amount;
    solde = round2(solde + delta);
    mouvements.push({
      date: d,
      amount: tx.amount,
      label: tx.label || "Virement",
      delta,
      soldeApres: solde,
    });
  }
  const partis = mouvements.filter((m) => m.delta > 0).reduce((s, m) => s + m.delta, 0);
  const revenus = mouvements.filter((m) => m.delta < 0).reduce((s, m) => s - m.delta, 0);
  return {
    nom: r.nom,
    soldeSaisi: r.solde,
    soldeDate: r.soldeDate,
    mouvements,
    partis: round2(partis),
    revenus: round2(revenus),
    solde: round2(solde),
  };
}

/** Noms des salariés du roster (virements « Virement pour NOM », « AC pour NOM »…). */
export function salariesRegex(store: DafStore): RegExp | null {
  const tokens = new Set<string>();
  for (const line of store.payrollLines) {
    for (const t of (line.fullName || "").split(/[\s.\-']+/)) {
      if (t.length >= 4) tokens.add(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    }
  }
  return tokens.size ? new RegExp(`\\b(${[...tokens].join("|")})\\b`, "i") : null;
}

/**
 * Virements déjà passés en banque pour la paie de netDate, par salarié : ils viennent en
 * déduction du net prévu pour ne pas être comptés deux fois. Fenêtre de J-20 à J+10.
 * Un virement va au salarié dont le nom complet est le plus précis (CISSE NASSER avant NR CISSE).
 */
export function netsDejaPayes(
  store: DafStore,
  rows: SocialPersonRow[],
  netDate: string,
  consommes: Set<string>,
): Map<string, number> {
  const paye = new Map<string, number>();
  const debut = addDaysIso(netDate, -20);
  const fin = addDaysIso(netDate, 10);
  const salaries = rows.map((r) => ({ id: r.id, montant: r.montant, jetons: jetonsNom(r.label) }));
  const ids = new Set(rows.map((r) => r.id));
  // Référentiel Pennylane : virement → compte 421 → salarié Suivi lié à ce compte.
  // On privilégie les salariés du mois (nets > 0) pour ne pas laisser une fiche à 0 €
  // « voler » le compte 421 d'un collègue encore à payer.
  const comptes = comptesSalaries(store);
  const lignesDuMois = store.payrollLines.filter((l) => ids.has(l.id));
  const salarieDuCompte = new Map(
    [
      ...associerComptesSalaries(
        lignesDuMois.length ? lignesDuMois : store.payrollLines,
        comptes,
      ),
    ].map(([id, c]) => [c.numero, id]),
  );
  for (const tx of store.bankTransactions ?? []) {
    if (tx.amount >= 0 || consommes.has(tx.id) || !isValidIso(tx.date)) continue;
    const date = tx.date.slice(0, 10);
    if (date < debut || date > fin) continue;
    let id: string | undefined;
    const libelle = jetonsNom(tx.label || "");
    const montantTx = Math.abs(tx.amount);
    const compte = comptes.length ? compteDuVirement(tx.label || "", comptes) : null;
    if (compte) {
      id = salarieDuCompte.get(compte.numero);
      // Compte d'une personne hors paie prévue (autre Mestari…) : pas un net de ce mois.
      if (id && !ids.has(id)) continue;
      // Compte 421 reconnu mais sans lien Suivi (libellé incomplet…) : repli sur le nom.
      if (!id) id = salarieParNom(libelle, salaries, paye, montantTx)?.id;
    } else {
      id = salarieParNom(libelle, salaries, paye, montantTx)?.id;
    }
    if (!id) continue;
    consommes.add(tx.id);
    paye.set(id, (paye.get(id) ?? 0) + montantTx);
  }
  return paye;
}

/**
 * Sans compte 421 reconnu : le salarié dont le nom complet est dans le libellé (le plus précis
 * d'abord, CISSE NASSER avant NR CISSE), sinon le seul dont une partie du nom y figure.
 * À montant égal de tokens, on départage par proximité du net prévu (plusieurs Mestari…).
 */
function salarieParNom<T extends { id: string; montant: number; jetons: string[] }>(
  libelle: string[],
  salaries: T[],
  paye: Map<string, number>,
  montantTx = 0,
): T | undefined {
  const complets = salaries.filter(
    (c) => c.jetons.length > 0 && jetonsCommuns(c.jetons, libelle) === c.jetons.length,
  );
  if (complets.length) {
    return complets.sort(
      (a, b) =>
        b.jetons.length - a.jetons.length ||
        Math.abs(a.montant - montantTx) - Math.abs(b.montant - montantTx) ||
        (paye.get(a.id) ?? 0) - (paye.get(b.id) ?? 0) ||
        b.montant - a.montant,
    )[0];
  }
  const partiels = salaries
    .map((c) => ({ c, n: jetonsCommuns(c.jetons, libelle) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || b.c.montant - a.c.montant);
  if (!partiels.length) return undefined;
  if (partiels.length === 1) return partiels[0]!.c;
  // Plus de jetons en commun que les autres (prénom flou Younes/Younousse + nom) : OK.
  // À score égal (ex. seul « MESTARI ») : trop ambigu, on ne rattache pas.
  return partiels[0]!.n > partiels[1]!.n ? partiels[0]!.c : undefined;
}

export function categorizeBankLabel(
  label: string,
  sens: "entree" | "sortie",
  clientTypes: Array<{ re: RegExp; type: TypeClient }>,
  salaries: RegExp | null = null,
): FluxCategorie {
  const l = label.toLowerCase();
  if (sens === "entree") {
    if (/factor|affacturage/.test(l)) return "affacturage";
    if (/\bpret\b|prêt|deblocage|déblocage/.test(l)) return "pret";
    if (/apport|compte courant|\bcca\b|c\/c/.test(l)) return "apport";
    for (const c of clientTypes) if (c.re.test(label)) return categorieForTypeClient(c.type);
    return "prive";
  }
  if (
    /urssaf|pro ?btp|cibtp|mutuelle|retraite|prevoyance|prévoyance|malakoff|humanis|klesia|ag2r/.test(
      l,
    )
  )
    return "charges_sociales";
  // \bpaie\b : « paiement » (Fleet Pro, Grenke…) n'est pas de la paie.
  if (/salaire|\bpaie\b|net a payer|net à payer|acompte sal/.test(l)) return "salaires";
  if (salaries?.test(label) && !/\bndf\b|note.{0,3}de.{0,3}frais|\bfrais\b/.test(l))
    return "salaires";
  if (/impot sur les soc|impôt sur les soc|\bis\b acompte|acompte is/.test(l)) return "is";
  if (/dgfip|impots|impôts|\btva\b/.test(l)) return "tva";
  if (/loyer|\bsci\b/.test(l)) return "loyer";
  if (/leasing|grenke|credit bail|crédit bail|lease|diac/.test(l)) return "leasing";
  if (/echeance pret|échéance prêt|ech pret|ech\. pret|remboursement emprunt|emprunt/.test(l))
    return "emprunt";
  if (/sous.?trait/.test(l)) return "sous_traitants";
  return "fournisseurs";
}

function categorizeRecurring(label: string, provider: string): FluxCategorie {
  const l = `${label} ${provider}`.toLowerCase();
  if (/immobili|loyer|\bsci\b|charges locatives/.test(l)) return "loyer";
  if (/leasing|cr[ée]dit bail|location mobili|grenke|lease/.test(l)) return "leasing";
  if (/emprunt|pr[êe]t/.test(l)) return "emprunt";
  return "fournisseurs";
}

/* ------------------------------------------------------------------ */
/* Contexte                                                            */
/* ------------------------------------------------------------------ */

export type TresoContext = {
  today: string;
  start: string;
  end: string;
};

export function buildTresoContext(today: string, moisPasses = 6, moisFuturs = 12): TresoContext {
  return {
    today,
    start: monthStartIso(addMonthsIso(today, -moisPasses, 1)),
    end: monthEndIso(addMonthsIso(today, moisFuturs, 1)),
  };
}

export type EntiteInput = {
  code: string;
  store: DafStore;
  reglages: TresoReglages;
  manuels: TresoFluxManuel[];
  ajustements: Record<string, TresoFluxAjustement>;
};

/* ------------------------------------------------------------------ */
/* Construction des flux d'une entité                                  */
/* ------------------------------------------------------------------ */

export type Draft = Omit<TresoFlux, "dateOrigine" | "editId" | "draggable"> & {
  editId?: string;
  draggable?: boolean;
  /** Date calculée affichée / restaurée par « ↺ » quand elle diffère de `date`. */
  dateOrigine?: string;
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Échéance théorique passée : on n'émet plus le flux (la banque prend le relais),
 * SAUF si l'utilisateur a décalé la date, sinon un salaire glissé après payday disparaît.
 */
function shouldEmitScheduledFlux(
  defaultDate: string,
  today: string,
  adj: TresoFluxAjustement | undefined,
): boolean {
  if (adj?.supprime) return false;
  if (defaultDate >= today) return true;
  return Boolean(adj?.date && isValidIso(adj.date));
}

function pushFlux(
  out: TresoFlux[],
  draft: Draft,
  ajustements: Record<string, TresoFluxAjustement>,
  ctx: TresoContext,
) {
  const adj = ajustements[draft.id];
  if (adj?.supprime) return;
  const dateOrigine = draft.dateOrigine ?? draft.date;
  let date = adj?.date && isValidIso(adj.date) ? adj.date : draft.date;
  const draggable = draft.draggable ?? draft.source !== "banque";
  const statut = adj?.statut ?? draft.statut;
  // Un prévisionnel échu est ramené à aujourd'hui, sauf s'il est marqué réalisé (date antidatée).
  if (draggable && date < ctx.today && statut !== "realise") date = ctx.today;
  if (date > ctx.end || date < ctx.start) return;
  let montant = draft.montant;
  let montantHt = draft.montantHt;
  let tva = draft.tva;
  const montantSaisi = adj?.montant != null && adj.montant >= 0;
  // Montant DSN / saisie manuelle : remplace l'estimation, TVA au prorata.
  if (montantSaisi) {
    const ratio = draft.montant > 0 ? adj!.montant! / draft.montant : 1;
    montant = round2(adj!.montant!);
    montantHt = round2(draft.montantHt * ratio);
    tva = round2(draft.tva * ratio);
  }
  if (!(montant > 0.005)) return;
  out.push({
    ...draft,
    editId: draft.editId ?? draft.id,
    montant,
    montantHt,
    tva,
    date,
    dateOrigine,
    montantOrigine: montantSaisi ? draft.montant : draft.montantOrigine,
    draggable,
    statut,
    categorie: adj?.categorie ?? draft.categorie,
    chantier: adj?.chantier ?? draft.chantier,
    ajuste: Boolean(
      adj &&
        (adj.date ||
          adj.montant != null ||
          adj.statut ||
          adj.categorie ||
          adj.affacture != null),
    ),
  });
}

/** Échéances d'un plan : montant réparti à parts égales, le reliquat d'arrondi sur la dernière. */
export function echeancierFlux(code: string, ech: Echeancier): Draft[] {
  const n = Math.max(1, Math.round(ech.nbEcheances));
  if (!isValidIso(ech.premiereDate) || !(ech.montant > 0)) return [];
  const part = Math.floor((ech.montant / n) * 100) / 100;
  const prefixe = ech.nature === "dette_sociale" ? "dette" : "ech";
  const jour = Number(ech.premiereDate.slice(8, 10));
  const out: Draft[] = [];
  for (let k = 0; k < n; k++) {
    const montant = k === n - 1 ? round2(ech.montant - part * (n - 1)) : part;
    out.push({
      id: `${prefixe}:${code}:${ech.id}@${k + 1}`,
      source: ech.nature === "cca" ? "cca" : ech.nature === "dette_sociale" ? "social" : "manuel",
      societeCode: code,
      sens: ech.sens,
      categorie: ech.categorie,
      libelle: n > 1 ? `${ech.libelle} (${k + 1}/${n})` : ech.libelle,
      montant,
      montantHt: montant,
      tva: 0,
      date: addMonthsIso(ech.premiereDate, k * Math.max(1, ech.periodiciteMois), jour),
      statut: "certain",
    });
  }
  return out;
}

/**
 * Facture affacturée (règles du pilotage Excel) : le factor verse la quotité
 * (80 %) moins sa commission, à l'échéance ou à J+N ; il retient le solde
 * (20 %) qu'il libère N jours plus tard. L'encours court entre les deux.
 */
function pushFactorReceipt(
  out: TresoFlux[],
  e: EntiteInput,
  ctx: TresoContext,
  inv: {
    id: string;
    libelle: string;
    dateFacture: string;
    totalTtc: number;
    restantTtc: number;
    statut: FluxStatut;
  },
  base: Omit<
    Draft,
    "id" | "categorie" | "libelle" | "montant" | "montantHt" | "tva" | "date" | "statut"
  >,
  o: {
    echeanceTheorique: string;
    encaissement: string;
    statut: FluxStatut;
    htRatio: number;
    categorie: FluxCategorie;
    /** Dépôt factor validé (ISO) → avance à dépôt + délai réglages. */
    depotFactorLe?: string | null;
  },
) {
  const r = e.reglages;
  const total = inv.totalTtc;
  const retenueFactor = total * (1 - r.affacturageQuotite);
  // Dépôt validé : l'avance arrive J+délai après le dépôt (souvent 2 j), pas à l'échéance.
  let dateCalculee =
    o.depotFactorLe && isValidIso(o.depotFactorLe)
      ? addDaysIso(o.depotFactorLe.slice(0, 10), r.affacturageDelaiJours)
      : r.affacturageVersement === "echeance"
        ? o.echeanceTheorique
        : addDaysIso(inv.dateFacture, r.affacturageDelaiJours);
  if (dateCalculee < ctx.today)
    dateCalculee = o.encaissement < ctx.today ? ctx.today : o.encaissement;
  const adjMain = e.ajustements[inv.id];
  const dateFactor = adjMain?.date && isValidIso(adjMain.date) ? adjMain.date : dateCalculee;
  // La date (glisser) est déjà intégrée à dateFactor ; statut / masquage s'appliquent aux deux flux.
  const adjSansDate = adjMain ? { ...adjMain, date: undefined } : undefined;
  // Reliquat ≤ retenue du factor : l'avance a déjà été versée, il ne reste que la libération.
  const avanceDejaVersee =
    inv.restantTtc < total - 0.01 && inv.restantTtc <= retenueFactor * 1.1 + 1;
  // Avance attendue mais pas vue en banque : reportée à aujourd'hui, la libération suit.
  const dateAvance = avanceDejaVersee ? dateFactor : maxIso(dateFactor, ctx.today);
  const dateLiberation = addDaysIso(dateAvance, r.affacturageLiberationJours);
  // Date de libération propre à la facture (ajustement « :gar ») ; statut / masquage hérités de la facture.
  const garId = `${inv.id}:gar`;
  const dateGar = e.ajustements[garId]?.date;
  const finFinancement =
    dateGar && isValidIso(dateGar) ? maxIso(dateGar, ctx.today) : dateLiberation;
  if (!avanceDejaVersee) {
    const finance = total * r.affacturageQuotite;
    const cout = total * r.affacturageCommission + r.affacturageFraisFixes;
    pushFlux(
      out,
      {
        ...base,
        id: inv.id,
        categorie: "affacturage",
        libelle: `Factor ${Math.round(r.affacturageQuotite * 100)} % : ${inv.libelle}`,
        montant: round2(finance - cout),
        montantHt: round2((finance - cout) * o.htRatio),
        tva: round2((finance - cout) * (1 - o.htRatio)),
        date: dateAvance,
        dateOrigine: dateCalculee,
        statut: o.statut,
        affacture: true,
        financement: {
          montant: finance,
          debut: dateAvance,
          fin: finFinancement,
          quotite: r.affacturageQuotite,
        },
      },
      adjSansDate ? { [inv.id]: adjSansDate } : {},
      ctx,
    );
  }
  const solde = avanceDejaVersee ? inv.restantTtc : retenueFactor;
  const adjGar =
    adjSansDate || dateGar
      ? { ...(adjSansDate ?? {}), refId: garId, societeCode: e.code, date: dateGar }
      : undefined;
  pushFlux(
    out,
    {
      ...base,
      id: garId,
      editId: inv.id,
      categorie: o.categorie,
      libelle: `Libération retenue factor ${Math.round((1 - r.affacturageQuotite) * 100)} % : ${inv.libelle}`,
      montant: round2(solde),
      montantHt: round2(solde * o.htRatio),
      tva: round2(solde * (1 - o.htRatio)),
      date:
        avanceDejaVersee && dateLiberation < ctx.today
          ? addDaysIso(ctx.today, r.reportRetardJours)
          : dateLiberation,
      statut: o.statut === "certain" ? "probable" : o.statut,
      affacture: true,
    },
    adjGar ? { [garId]: adjGar } : {},
    ctx,
  );
}

/**
 * Encaissement d'une facture client (émise ou projetée) selon les règles :
 * délai par type, retenue de garantie, affacturage à J+3 net de commission.
 */
function pushClientReceipt(
  out: TresoFlux[],
  e: EntiteInput,
  ctx: TresoContext,
  inv: {
    id: string;
    source: "facture_client" | "projection";
    libelle: string;
    tiers?: string | undefined;
    numero?: string | undefined;
    chantier?: string | undefined;
    dateFacture: string;
    echeance?: string | undefined;
    totalTtc: number;
    restantTtc: number;
    tauxTva: number;
    typeClient: TypeClient;
    affacture: boolean;
    statut: FluxStatut;
    /** Dépôt factor validé (override Clients). */
    depotFactorLe?: string | null;
    /** Force la date d'encaissement (CA projeté chantier, etc.). */
    dateEncaissementForce?: string | null;
  },
) {
  const r = e.reglages;
  const adj = e.ajustements[inv.id];
  const typeClient = adj?.typeClient ?? inv.typeClient;
  const affacture = adj?.affacture ?? inv.affacture;
  const categorie = categorieForTypeClient(typeClient);
  const clientTerm = e.store.clientTerms.find(
    (t) =>
      t.active &&
      inv.tiers &&
      inv.tiers.toLocaleLowerCase("fr").startsWith(t.clientName.toLocaleLowerCase("fr")),
  );
  const delai = clientTerm?.delayDays ?? delaiForType(typeClient, r);
  let encaissement =
    inv.dateEncaissementForce && isValidIso(inv.dateEncaissementForce)
      ? inv.dateEncaissementForce
      : r.utiliserEcheancePennylane && inv.echeance && isValidIso(inv.echeance)
        ? inv.echeance
        : addDaysIso(inv.dateFacture, delai);
  const echeanceTheorique = encaissement;
  let statut = inv.statut;
  const joursRetard = Math.max(0, diffDays(ctx.today, encaissement));
  if (encaissement < ctx.today) {
    // Échue : replacée selon l'ancienneté du retard plutôt que toutes le même jour.
    const report =
      joursRetard <= 30
        ? r.reportRetardJours
        : joursRetard <= 90
          ? r.reportRetardJours * 2
          : r.reportRetardJours * 4;
    encaissement = addDaysIso(ctx.today, report);
    statut = joursRetard > 90 ? "hypothese" : "probable";
  }

  const htRatio = 1 / (1 + inv.tauxTva);
  const base = {
    source: inv.source,
    societeCode: e.code,
    sens: "entree" as const,
    tiers: inv.tiers,
    numero: inv.numero,
    chantier: inv.chantier,
    typeClient,
    dateFacture: inv.dateFacture,
    echeance: inv.echeance,
    resteDu: inv.source === "facture_client" ? inv.restantTtc : undefined,
    joursRetard: joursRetard || undefined,
    editId: inv.id,
    compte: affacture ? "467200000" : "706000000",
    compteLabel: affacture
      ? `CA TTC Factor${inv.tiers ? ` - ${inv.tiers}` : ""}`
      : `CA TTC Clients${inv.tiers ? ` - ${inv.tiers}` : ""}`,
  };

  if (affacture) {
    pushFactorReceipt(out, e, ctx, inv, base, {
      echeanceTheorique,
      encaissement,
      statut,
      htRatio,
      categorie,
      depotFactorLe: inv.depotFactorLe,
    });
    return;
  }

  const withRg =
    r.retenueGarantieTaux > 0 && (typeClient !== "sous_traitance" || r.retenueSurSousTraitance);
  let principal = inv.restantTtc;
  let retenue = 0;
  if (withRg) {
    const rgTotal = inv.totalTtc * r.retenueGarantieTaux;
    if (inv.restantTtc < inv.totalTtc - 0.01 && inv.restantTtc <= rgTotal * 1.2) {
      // Facture déjà réglée hors retenue : le reliquat EST la retenue.
      retenue = inv.restantTtc;
      principal = 0;
    } else if (
      inv.restantTtc >= inv.totalTtc - 0.01 &&
      (inv.source !== "facture_client" || r.retenueSurFacturesPennylane)
    ) {
      retenue = rgTotal;
      principal = inv.restantTtc - retenue;
    }
  }

  if (principal > 0.005) {
    pushFlux(
      out,
      {
        ...base,
        id: inv.id,
        categorie,
        libelle: inv.libelle,
        montant: round2(principal),
        montantHt: round2(principal * htRatio),
        tva: round2(principal * (1 - htRatio)),
        date: encaissement,
        statut,
        affacture: false,
      },
      e.ajustements,
      ctx,
    );
  }
  if (retenue > 0.005) {
    let dateRg = addMonthsIso(inv.dateFacture, r.retenueGarantieMois);
    if (dateRg < ctx.today) dateRg = addDaysIso(ctx.today, r.reportRetardJours);
    pushFlux(
      out,
      {
        ...base,
        id: `${inv.id}:rg`,
        editId: `${inv.id}:rg`,
        source: "retenue",
        categorie,
        libelle: `Retenue de garantie : ${inv.libelle}`,
        montant: round2(retenue),
        montantHt: round2(retenue * htRatio),
        tva: round2(retenue * (1 - htRatio)),
        date: dateRg,
        statut: inv.statut === "hypothese" ? "hypothese" : "probable",
      },
      e.ajustements,
      ctx,
    );
  }
}

/** Échue depuis plus de creanceExclusionJours (hors reliquat de retenue de garantie). */
function isCreanceDouteuse(
  inv: ClientInvoice,
  restant: number,
  r: TresoReglages,
  today: string,
): boolean {
  if (!r.creanceExclusionJours || !inv.dueDate || !isValidIso(inv.dueDate)) return false;
  const total = inv.amountTtc ?? restant;
  const estRetenue = restant < total - 0.01 && restant <= total * r.retenueGarantieTaux * 1.2;
  return !estRetenue && diffDays(today, inv.dueDate) > r.creanceExclusionJours;
}

export type CreanceDouteuse = {
  client: string;
  numero?: string | undefined;
  echeance: string;
  montant: number;
  joursRetard: number;
};

/** Factures écartées du prévisionnel car trop anciennes. */
export function creancesDouteuses(e: EntiteInput, today: string): CreanceDouteuse[] {
  return e.store.clientInvoices
    .map((inv) => ({ inv, restant: invoiceRemaining(inv) }))
    .filter(
      ({ inv, restant }) => restant > 0.005 && isCreanceDouteuse(inv, restant, e.reglages, today),
    )
    .map(({ inv, restant }) => ({
      client: inv.client || "Client",
      numero: inv.number,
      echeance: inv.dueDate!,
      montant: restant,
      joursRetard: diffDays(today, inv.dueDate!),
    }))
    .sort((a, b) => b.montant - a.montant);
}

function invoiceRemaining(inv: ClientInvoice): number {
  if (inv.status === "paye") return 0;
  return inv.remainingAmountTtc ?? inv.amountTtc ?? inv.amountHt ?? 0;
}

/**
 * Si l'avance factor (~80 %) est déjà encaissée mais Pennylane laisse le TTC ouvert,
 * le prévisionnel ne doit plus porter l'avance — seulement la retenue (~20 %).
 */
export function restantApresAvanceFactor(
  inv: ClientInvoice,
  restant: number,
  total: number,
  r: TresoReglages,
  avanceForcee: boolean,
): number {
  if (!(total > 0) || !(restant > 0)) return restant;
  const quotite = r.affacturageQuotite > 0 ? r.affacturageQuotite : 0.8;
  const retenue = total * (1 - quotite);
  const avance = total * quotite;
  const deja =
    avanceForcee ||
    (inv.factorCollected != null && inv.factorCollected >= avance * 0.85) ||
    (restant < total - 0.01 && restant <= retenue * 1.2 + 1);
  if (!deja) return restant;
  if (restant >= total - 0.01) return round2(retenue);
  return round2(Math.min(restant, retenue * 1.2 + 1));
}

function monthKeysBetween(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  let m = monthStartIso(startIso);
  while (m <= endIso) {
    out.push(m.slice(0, 7));
    m = addMonthsIso(m, 1, 1);
  }
  return out;
}

export type ProjectionStats = {
  caMensuelHt: number;
  /** Origine du CA mensuel projeté. */
  caMensuelSource: "reglage" | "erp" | "historique" | "aucun";
  /** Mois du snapshot Suivi si source = erp. */
  caProjeteMonthKey?: string | undefined;
  saisonnalite: Record<number, number>;
  mix: Record<TypeClient, number>;
  ratioAchats: number;
  ratioAchatsSource: "banque" | "reglage" | "defaut";
  moisHistorique: number;
};

/** Statistiques réelles Pennylane (+ CA projeté ERP si dispo) pour la projection d'activité. */
export function computeProjectionStats(e: EntiteInput, today: string): ProjectionStats {
  const curMonth = today.slice(0, 7);
  const caByMonth = new Map<string, number>();
  const caByType: Record<TypeClient, number> = { public: 0, prive: 0, sous_traitance: 0 };
  const twelveAgo = addMonthsIso(`${curMonth}-01`, -12, 1).slice(0, 7);
  for (const inv of e.store.clientInvoices) {
    const mk = (inv.date || "").slice(0, 7);
    if (!mk || mk >= curMonth) continue;
    const ht = inv.amountHt ?? (inv.amountTtc ?? 0) / 1.2;
    caByMonth.set(mk, (caByMonth.get(mk) ?? 0) + ht);
    if (mk >= twelveAgo && ht > 0) caByType[classifyClient(inv.client, e.reglages)] += ht;
  }
  const last12 = [...caByMonth.entries()].filter(([mk]) => mk >= twelveAgo);
  // Priorité : forçage réglages > CA projeté Suivi > moyenne 12 mois Pennylane.
  let caMensuelHt = 0;
  let caMensuelSource: ProjectionStats["caMensuelSource"] = "aucun";
  let caProjeteMonthKey: string | undefined;
  if (e.reglages.projectionCaMensuelHt > 0) {
    caMensuelHt = e.reglages.projectionCaMensuelHt;
    caMensuelSource = "reglage";
  } else {
    const erpHt = caProjetePourProjection(e.store.projectedCaSnapshot);
    if (erpHt != null && erpHt > 0) {
      caMensuelHt = erpHt;
      caMensuelSource = "erp";
      caProjeteMonthKey = e.store.projectedCaSnapshot?.monthKey;
    } else if (last12.length) {
      caMensuelHt = last12.reduce((s, [, v]) => s + v, 0) / 12;
      caMensuelSource = "historique";
    }
  }

  const overall =
    caByMonth.size > 0 ? [...caByMonth.values()].reduce((s, v) => s + v, 0) / caByMonth.size : 0;
  const saisonnalite: Record<number, number> = {};
  for (let m = 1; m <= 12; m++) {
    const vals = [...caByMonth.entries()]
      .filter(([mk]) => Number(mk.slice(5, 7)) === m)
      .map(([, v]) => v);
    const raw =
      vals.length && overall > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length / overall : 1;
    saisonnalite[m] = Math.min(2.5, Math.max(0.3, 0.7 * raw + 0.3));
  }
  // Normalise pour que la moyenne annuelle reste égale au CA mensuel moyen.
  const meanFactor = Object.values(saisonnalite).reduce((s, v) => s + v, 0) / 12;
  for (let m = 1; m <= 12; m++) saisonnalite[m] = saisonnalite[m]! / (meanFactor || 1);

  const totalType = caByType.public + caByType.prive + caByType.sous_traitance;
  const mix: Record<TypeClient, number> =
    totalType > 0
      ? {
          public: caByType.public / totalType,
          prive: caByType.prive / totalType,
          sous_traitance: caByType.sous_traitance / totalType,
        }
      : { public: 0.1, prive: 0.2, sous_traitance: 0.7 };

  let ratioAchats = 0.55;
  let ratioAchatsSource: ProjectionStats["ratioAchatsSource"] = "defaut";
  if (e.reglages.projectionRatioAchats >= 0) {
    ratioAchats = e.reglages.projectionRatioAchats;
    ratioAchatsSource = "reglage";
  } else {
    // Ratio (décaissements hors social et récurrents) / encaissements sur 6 mois de banque.
    const months = Array.from({ length: 6 }, (_, i) =>
      addMonthsIso(`${curMonth}-01`, -(i + 1), 1).slice(0, 7),
    );
    let inflow = 0;
    let outflow = 0;
    const covered = new Set<string>();
    for (const tx of e.store.bankTransactions ?? []) {
      const mk = (tx.date || "").slice(0, 7);
      if (!months.includes(mk)) continue;
      covered.add(mk);
      if (estVirementReserve(e.reglages.reserve, tx.label || "")) continue;
      if (tx.amount > 0) inflow += tx.amount;
      else outflow += -tx.amount;
    }
    if (covered.size >= 2 && inflow > 0) {
      const social = buildSocialEngine(e.store, [...covered]);
      const socialTotal = [...covered].reduce(
        (s, mk) => s + (social.byMonth[mk]?.totalDisbursements ?? 0),
        0,
      );
      const recurringMonthly = activeRecurring(e.store).reduce(
        (s, p) =>
          s +
          (p.periodicity === "trimestriel"
            ? p.amountTtc / 3
            : p.periodicity === "annuel"
              ? p.amountTtc / 12
              : p.amountTtc),
        0,
      );
      const achats = outflow - socialTotal - recurringMonthly * covered.size;
      ratioAchats = Math.min(0.85, Math.max(0, achats / inflow));
      ratioAchatsSource = "banque";
    }
  }

  return {
    caMensuelHt,
    caMensuelSource,
    caProjeteMonthKey,
    saisonnalite,
    mix,
    ratioAchats,
    ratioAchatsSource,
    moisHistorique: caByMonth.size,
  };
}

type SocialPersonRow = { id: string; label: string; montant: number };

/** Nets mensuels par salarié (virements individuels). */
function socialNetRows(store: DafStore, monthKey: string): SocialPersonRow[] {
  return store.payrollLines
    .map((line) => ({
      id: line.id,
      label: line.fullName || "Salarié",
      montant: forecastNetForMonth(line, monthKey),
    }))
    .filter((r) => r.montant > 0.5)
    .sort((a, b) => b.montant - a.montant);
}

/**
 * Charges payées collectivement aux organismes (DSN), jamais par salarié.
 * Une ligne par organisme et par mois de cotisation.
 */
const CHARGES_ORGANISMES: Array<{
  key: string;
  label: string;
  compte: string;
  pick: (row: SocialMonthBreakdown) => number;
}> = [
  { key: "urssaf", label: "URSSAF", compte: "645100000", pick: (r) => r.urssaf },
  { key: "mutuelle", label: "PRO BTP Mutuelle", compte: "645200000", pick: (r) => r.mutuelle },
  { key: "retraite", label: "PRO BTP", compte: "645300000", pick: (r) => r.retraite },
  { key: "cibtp", label: "CIBTP", compte: "647500000", pick: (r) => r.cibtp },
];

function activeRecurring(store: DafStore) {
  return store.recurringPayments.filter(
    (p) =>
      p.active &&
      p.periodicity !== "ponctuel" &&
      !/^total$/i.test((p.providerName || "").trim()) &&
      p.amountTtc > 0,
  );
}

/**
 * Prélèvement récurrent déjà vu en banque sur le mois (ex. loyer SCI REFT payé
 * le 19 alors que l'échéance théorique était le 1er — éventuellement décalée).
 */
export function recurrentDejaPayeEnBanque(
  p: { providerName?: string; accountLabel?: string; amountTtc: number },
  monthKey: string,
  bankTransactions: DafStore["bankTransactions"] | undefined,
  usedTxIds: Set<string>,
): boolean {
  // Nom du fournisseur prioritaire (ex. « SCI REFT ») — pas le libellé comptable
  // (« Locations immobilières »), sinon le match banque échoue.
  const nom = (p.providerName || p.accountLabel || "").trim();
  const cibles = motsReserve(nom).map((t) => t.slice(0, 6));
  if (!cibles.length || !(p.amountTtc > 0)) return false;
  const tol = Math.max(50, p.amountTtc * 0.15);
  for (const tx of bankTransactions ?? []) {
    if (usedTxIds.has(tx.id)) continue;
    const d = (tx.date || "").slice(0, 10);
    if (d.slice(0, 7) !== monthKey) continue;
    if (!(tx.amount < -0.005)) continue;
    const label = tx.label || "";
    const mots = motsReserve(label);
    if (!cibles.every((c) => mots.some((m) => m.startsWith(c)))) continue;
    const abs = Math.abs(tx.amount);
    if (Math.abs(abs - p.amountTtc) > tol) continue;
    usedTxIds.add(tx.id);
    return true;
  }
  return false;
}

function bankFlux(e: EntiteInput, ctx: TresoContext, out: TresoFlux[]) {
  const clientTypes: Array<{ re: RegExp; type: TypeClient }> = [];
  const seen = new Set<string>();
  for (const inv of e.store.clientInvoices) {
    const name = (inv.client || "").trim();
    if (name.length < 4 || seen.has(name)) continue;
    seen.add(name);
    const key = name.split(/[\s-]+/)[0]!;
    if (key.length < 4) continue;
    clientTypes.push({
      re: new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
      type: classifyClient(name, e.reglages),
    });
  }

  const salaries = salariesRegex(e.store);
  for (const tx of e.store.bankTransactions ?? []) {
    if (!isValidIso(tx.date) || tx.date < ctx.start || tx.date > ctx.today) continue;
    if (!tx.amount) continue;
    // Mise à l'abri / réinjection : la réserve fait partie du solde, ce n'est pas un flux.
    if (estVirementReserve(e.reglages.reserve, tx.label || "")) continue;
    const sens = tx.amount > 0 ? "entree" : "sortie";
    const montant = round2(Math.abs(tx.amount));
    pushFlux(
      out,
      {
        id: `bk:${e.code}:${tx.id}`,
        source: "banque",
        societeCode: e.code,
        sens,
        categorie: categorizeBankLabel(tx.label || "", sens, clientTypes, salaries),
        libelle: tx.label || "Opération bancaire",
        montant,
        montantHt: montant,
        tva: 0,
        date: tx.date.slice(0, 10),
        statut: "realise",
        draggable: false,
      },
      {},
      ctx,
    );
  }
}

export function buildEntiteFlux(e: EntiteInput, ctx: TresoContext): TresoFlux[] {
  const out: TresoFlux[] = [];
  const r = e.reglages;
  const curMonth = ctx.today.slice(0, 7);
  const futureMonths = monthKeysBetween(ctx.today, ctx.end);

  // 1. Réalisé : relevé bancaire Pennylane.
  bankFlux(e, ctx, out);

  // 2. Factures clients ouvertes Pennylane (hors créances douteuses / exclues UI).
  for (const inv of e.store.clientInvoices) {
    let restant = invoiceRemaining(inv);
    if (restant <= 0.005 || !isValidIso(inv.date)) continue;
    const ov = e.store.clientInvoiceOverrides?.[inv.id];
    if (ov?.exclu) continue;
    if (isCreanceDouteuse(inv, restant, r, ctx.today)) continue;
    const total = Math.max(inv.amountTtc ?? restant, restant);
    const tauxTva =
      inv.amountHt && inv.amountTtc && inv.amountHt > 0 ? inv.amountTtc / inv.amountHt - 1 : 0;
    // Override UI prioritaire ; sinon factured / liste clients / modèle Pennylane.
    const affacture =
      ov?.modeEncaissement === "factor"
        ? true
        : ov?.modeEncaissement === "banque"
          ? false
          : Boolean(inv.factored) ||
            clientAffacture(inv.client, r) ||
            modeleFactureFactor(inv, r);
    // Avance déjà reçue (case cochée ou factorCollected) alors que Pennylane
    // affiche encore le TTC entier → ne garder que la retenue dans le prévisionnel.
    if (affacture) {
      restant = restantApresAvanceFactor(inv, restant, total, r, ov?.avanceFactorRecue === true);
      if (restant <= 0.005) continue;
    }
    pushClientReceipt(out, e, ctx, {
      id: `ci:${e.code}:${inv.pennylaneId ?? inv.id}`,
      source: "facture_client",
      libelle: `${inv.client || "Client"}${inv.number ? ` · ${inv.number}` : ""}`,
      tiers: inv.client,
      numero: inv.number,
      chantier: inv.chantier || inv.chantierCode,
      dateFacture: inv.date!.slice(0, 10),
      echeance: inv.dueDate,
      totalTtc: total,
      restantTtc: restant,
      tauxTva: Math.max(0, Math.round(tauxTva * 1000) / 1000),
      typeClient: classifyClient(inv.client, r),
      affacture,
      statut: inv.status === "en_retard" ? "probable" : "certain",
      depotFactorLe: ov?.depotFactorLe ?? null,
    });
  }

  // 3. Factures fournisseurs ouvertes (hors archivées ; avoirs ouverts imputés par fournisseur).
  // Déjà débitées en banque (même si Pennylane les laisse « ouvertes ») : exclues via regles.
  const paiementsFourn = etatPaiementsFournisseurs(e.store, ctx.today);
  const preparesIds = new Set(paiementsFourn.prepares.map((i) => i.pennylaneId ?? i.id));
  const horsEnveloppeIds = e.reglages.horsEnveloppe ?? {};
  const facturesOuvertesPourEnveloppe: Array<{
    id: string;
    dateFacture: string | undefined;
    montantTtc: number;
    categorie: FluxCategorie;
  }> = [];
  for (const { inv, restant } of supplierPayables(e.store.supplierInvoices)) {
    const sid = inv.pennylaneId ?? inv.id;
    if (paiementsFourn.regles.has(sid)) continue;
    // Déjà projetée en « paiement préparé » : ne pas la rejouer comme ouverte.
    if (preparesIds.has(sid)) continue;
    let date =
      inv.dueDate && isValidIso(inv.dueDate)
        ? inv.dueDate
        : isValidIso(inv.date)
          ? addDaysIso(inv.date!, 30)
          : ctx.today;
    if (date < ctx.today) date = addDaysIso(ctx.today, 7);
    const categorie = categorieFactureFournisseur(inv);
    const tva = inv.amountTva && inv.amountTtc ? (inv.amountTva / inv.amountTtc) * restant : 0;
    const id = `si:${e.code}:${sid}`;
    facturesOuvertesPourEnveloppe.push({
      id,
      dateFacture: inv.date,
      montantTtc: round2(restant),
      categorie,
    });
    pushFlux(
      out,
      {
        id,
        source: "facture_fournisseur",
        societeCode: e.code,
        sens: "sortie",
        categorie,
        libelle: `${supplierDisplayName(inv) || "Fournisseur"}${inv.number ? ` · ${inv.number}` : ""}`,
        tiers: supplierDisplayName(inv),
        compte: inv.accountNumber || undefined,
        compteLabel: inv.accountLabel || supplierDisplayName(inv) || undefined,
        numero: inv.number,
        montant: round2(restant),
        montantHt: round2(restant - tva),
        tva: round2(tva),
        date,
        dateFacture: inv.date,
        statut: "certain",
        horsEnveloppe: Boolean(horsEnveloppeIds[id]) || undefined,
      },
      e.ajustements,
      ctx,
    );
  }

  // 3 ter. Payées dans Pennylane mais pas débitées : virement préparé, encore à sortir.
  for (const inv of paiementsFourn.prepares) {
    const montant = round2(inv.amountTtc ?? 0);
    const tva = inv.amountTva && inv.amountTtc ? (inv.amountTva / inv.amountTtc) * montant : 0;
    const echeance = inv.dueDate && isValidIso(inv.dueDate) ? inv.dueDate : ctx.today;
    const categorie = categorieFactureFournisseur(inv);
    const id = `si:${e.code}:${inv.pennylaneId ?? inv.id}`;
    facturesOuvertesPourEnveloppe.push({
      id,
      dateFacture: inv.date,
      montantTtc: montant,
      categorie,
    });
    pushFlux(
      out,
      {
        id,
        source: "facture_fournisseur",
        societeCode: e.code,
        sens: "sortie",
        categorie,
        libelle: `${supplierDisplayName(inv) || "Fournisseur"}${inv.number ? ` · ${inv.number}` : ""}`,
        tiers: supplierDisplayName(inv),
        compte: inv.accountNumber || undefined,
        compteLabel: inv.accountLabel || supplierDisplayName(inv) || undefined,
        numero: inv.number,
        montant,
        montantHt: round2(montant - tva),
        tva: round2(tva),
        // Préparé mais pas sorti : au plus tôt demain, sinon à l'échéance.
        date: echeance > ctx.today ? echeance : addDaysIso(ctx.today, 1),
        dateFacture: inv.date,
        statut: "probable",
        paiementPrepare: true,
        horsEnveloppe: Boolean(horsEnveloppeIds[id]) || undefined,
      },
      e.ajustements,
      ctx,
    );
  }

  // 3 bis. Demandes d'achat ERP pas encore facturées : sortie théorique à 30 jours fin de mois.
  for (const { demande: d, echeance, montantTtc, montantHt, joursRetard } of demandesAProjeter(
    e.store.demandesAchat ?? [],
    e.store.supplierInvoices,
    ctx.today,
  )) {
    const id = `da:${e.code}:${d.id}`;
    if (e.ajustements[id]?.supprime) continue;
    pushFlux(
      out,
      {
        id,
        source: "demande_achat",
        societeCode: e.code,
        sens: "sortie",
        categorie: /sous.?trait/i.test(`${d.categorie || ""} ${d.libelle || ""}`)
          ? "sous_traitants"
          : "fournisseurs",
        libelle: `${d.fournisseur || "Fournisseur"}${d.numeroBdc ? ` · ${d.numeroBdc}` : d.libelle ? ` · ${d.libelle}` : ""}`,
        tiers: d.fournisseur,
        numero: d.numeroBdc,
        chantier: d.chantier,
        montant: montantTtc,
        montantHt,
        tva: round2(montantTtc - montantHt),
        // Échue sans facture reçue : raté possible, gardée et reportée comme les factures.
        date: joursRetard ? addDaysIso(ctx.today, 7) : echeance,
        dateOrigine: echeance,
        echeance,
        joursRetard: joursRetard || undefined,
        statut: statutDemandeAchat(d),
        horsEnveloppe: Boolean(horsEnveloppeIds[id]) || undefined,
      },
      e.ajustements,
      ctx,
    );
  }

  // Engagements qui consomment les enveloppes budget (DA + factures, hors « hors enveloppe »).
  const achatsEngages = achatsEngagesParMois({
    code: e.code,
    demandesAchat: e.store.demandesAchat ?? [],
    supplierInvoices: e.store.supplierInvoices,
    today: ctx.today,
    horsEnveloppe: horsEnveloppeIds,
    supprimes: e.ajustements,
    facturesOuvertes: facturesOuvertesPourEnveloppe,
  });
  // Alias pour la projection (ne couvre que le reste après engagements).
  const achatsEngagesParMoisMap = achatsEngages.parMois;

  // 4. Prélèvements récurrents (Réglages → Prélèvements).
  // Si le débit banque du mois est déjà là (loyer payé), on n'émet pas — même décalé.
  const recurrentsPayesTx = new Set<string>();
  for (const p of activeRecurring(e.store)) {
    const categorie = categorizeRecurring(p.accountLabel, p.providerName);
    const day = categorie === "loyer" ? 1 : 5;
    for (const mk of futureMonths) {
      const m = Number(mk.slice(5, 7));
      if (p.periodicity === "trimestriel" && (m - 1) % 3 !== 0) continue;
      if (p.periodicity === "annuel" && mk.slice(5, 7) !== "01") continue;
      const date = `${mk}-${String(day).padStart(2, "0")}`;
      const id = `rec:${e.code}:${p.id}@${mk}`;
      if (!shouldEmitScheduledFlux(date, ctx.today, e.ajustements[id])) continue;
      if (
        recurrentDejaPayeEnBanque(p, mk, e.store.bankTransactions, recurrentsPayesTx)
      ) {
        continue;
      }
      pushFlux(
        out,
        {
          id,
          source: "recurrent",
          societeCode: e.code,
          sens: "sortie",
          categorie,
          libelle: `${p.providerName || p.accountLabel}${p.accountLabel && p.providerName ? ` (${p.accountLabel})` : ""}`,
          tiers: p.providerName,
          compte: p.accountNumber || undefined,
          compteLabel:
            p.accountLabel && p.providerName
              ? `${p.accountLabel} - ${p.providerName}`
              : p.accountLabel || p.providerName || undefined,
          montant: round2(p.amountTtc),
          montantHt: round2(p.amountHt || p.amountTtc),
          tva: round2(p.amountTva || 0),
          date,
          statut: "certain",
          recurrent: true,
        },
        e.ajustements,
        ctx,
      );
    }
  }

  // 5. Social : nets par salarié (virements individuels) + charges par organisme (paiement
  // collectif post-DSN : URSSAF, PRO BTP, CIBTP…). Dates configurées dans Réglages → Social.
  // M-1 inclus : ses cotisations (et ses nets si payés le mois suivant) tombent dans le mois courant.
  const socialMonths = [addMonthsIso(`${curMonth}-01`, -1, 1).slice(0, 7), ...futureMonths];
  const social = buildSocialEngine(e.store, socialMonths);
  const nonZero = social.months.filter((m) => m.totalDisbursements > 0);
  const fallback = nonZero.at(-1);
  const virementsSalaires = new Set<string>();
  socialMonths.forEach((mk) => {
    const row =
      social.byMonth[mk] && social.byMonth[mk]!.totalDisbursements > 0
        ? social.byMonth[mk]!
        : fallback;
    if (!row) return;
    const statut: FluxStatut = futureMonths.indexOf(mk) <= 3 ? "certain" : "probable";
    const netDate = r.socialNetMoisSuivant
      ? addMonthsIso(`${mk}-01`, 1, r.socialNetJour)
      : `${mk}-${String(r.socialNetJour).padStart(2, "0")}`;
    const chargesDate = addMonthsIso(`${mk}-01`, 1, r.socialChargesJour);
    const periode = `${mk.slice(5, 7)}/${mk.slice(0, 4)}`;

    if (row.netTotal > 0) {
      const netRows = socialNetRows(e.store, row.monthKey);
      if (netRows.length) {
        const payes = netsDejaPayes(e.store, netRows, netDate, virementsSalaires);
        for (const p of netRows) {
          const id = `soc:${e.code}:net:${p.id}@${mk}`;
          if (!shouldEmitScheduledFlux(netDate, ctx.today, e.ajustements[id])) continue;
          const paye = payes.get(p.id) ?? 0;
          const reste = p.montant - paye;
          // Écart d'arrondi de paie : le net est considéré comme réglé.
          if (paye > 0 && reste <= Math.max(5, p.montant * 0.02)) continue;
          pushFlux(
            out,
            {
              id,
              source: "social",
              societeCode: e.code,
              sens: "sortie",
              categorie: "salaires",
              libelle: `${p.label}, net ${periode}${paye > 0 ? " (reste à payer)" : ""}`,
              tiers: p.label,
              compte: "641000000",
              compteLabel: `Salaire NET - ${p.label}`,
              montant: round2(reste),
              montantHt: round2(reste),
              tva: 0,
              date: netDate,
              statut,
              recurrent: true,
            },
            e.ajustements,
            ctx,
          );
        }
      } else {
        // Pas de roster détaillé pour cette entité : flux agrégé (comportement antérieur).
        const id = `soc:${e.code}:net@${mk}`;
        if (shouldEmitScheduledFlux(netDate, ctx.today, e.ajustements[id])) {
          pushFlux(
            out,
            {
              id,
              source: "social",
              societeCode: e.code,
              sens: "sortie",
              categorie: "salaires",
              libelle: `Salaires nets ${periode}`,
              compte: "641000000",
              compteLabel: "Salaire NET (mensuel)",
              montant: round2(row.netTotal),
              montantHt: round2(row.netTotal),
              tva: 0,
              date: netDate,
              statut,
              recurrent: true,
            },
            e.ajustements,
            ctx,
          );
        }
      }
    }

    for (const org of CHARGES_ORGANISMES) {
      const montant = round2(org.pick(row));
      if (!(montant > 0.5)) continue;
      const id = `soc:${e.code}:charges:${org.key}@${mk}`;
      if (!shouldEmitScheduledFlux(chargesDate, ctx.today, e.ajustements[id])) continue;
      pushFlux(
        out,
        {
          id,
          source: "social",
          societeCode: e.code,
          sens: "sortie",
          categorie: "charges_sociales",
          libelle: `${org.label}, charges ${periode}`,
          tiers: org.label,
          compte: org.compte,
          compteLabel: org.label,
          montant,
          montantHt: montant,
          tva: 0,
          date: chargesDate,
          statut,
          recurrent: true,
        },
        e.ajustements,
        ctx,
      );
    }
  });

  // 6. Comptes courants d'associés prévus (plan du pilotage, sauf si remplacé par les échéanciers).
  for (const c of r.ccaDepuisPilotage ? e.store.ccaForecast : []) {
    const date = `${c.monthKey}-10`;
    const id = `cca:${e.code}:${c.id}`;
    if (!shouldEmitScheduledFlux(date, ctx.today, e.ajustements[id])) continue;
    pushFlux(
      out,
      {
        id,
        source: "cca",
        societeCode: e.code,
        sens: c.kind === "apport" ? "entree" : "sortie",
        categorie: c.kind === "apport" ? "apport" : "emprunt",
        libelle: `${c.kind === "apport" ? "Apport" : "Remboursement"} ${c.accountLabel}`,
        compte: c.accountNumber || undefined,
        compteLabel: c.accountLabel || undefined,
        montant: round2(c.amount),
        montantHt: round2(c.amount),
        tva: 0,
        date,
        statut: "probable",
      },
      e.ajustements,
      ctx,
    );
  }

  // 6 bis. Échéanciers saisis en une ligne (arriérés sociaux, comptes courants, plans de paiement).
  for (const ech of r.echeanciers ?? []) {
    for (const f of echeancierFlux(e.code, ech)) {
      if (!shouldEmitScheduledFlux(f.date, ctx.today, e.ajustements[f.id])) continue;
      pushFlux(out, f, e.ajustements, ctx);
    }
  }

  // Prépare les occurrences manuelles / enveloppes avant la projection (netting).
  const paieGereeParMoteur = e.store.payrollLines.length > 0;
  const opexCouvertParPennylane = e.store.supplierInvoices.length > 0;
  const moisCourantManuels = ctx.today.slice(0, 7);
  const enveloppeLignes: EnveloppeLigne[] = [];
  type ManuelOcc = {
    m: TresoFluxManuel;
    n: number;
    id: string;
    date: string;
    step: number;
    tva: number;
    ttc: number;
    isEnveloppe: boolean;
    isPipeline: boolean;
  };
  const manuelOccs: ManuelOcc[] = [];
  const pipelineLignes: EnveloppeLigne[] = [];
  // SCI REFT (et charges locatives) déjà en prélèvements récurrents → ne pas
  // rejouer les lignes forecast Excel (fcst:613210 / 614100), sinon doublon.
  const loyerCouvertParRecurrent = activeRecurring(e.store).some((p) => {
    const compte = String(p.accountNumber || "").replace(/\D/g, "");
    const label = `${p.providerName || ""} ${p.accountLabel || ""}`;
    return (
      /^61321|^61410/.test(compte) || /sci\s*reft|locations immobili|charges locatives/i.test(label)
    );
  });
  for (const m of e.manuels) {
    if (!isValidIso(m.date)) continue;
    const fromForecast = m.id.startsWith("fcst:");
    if (
      paieGereeParMoteur &&
      (m.categorie === "salaires" || m.categorie === "charges_sociales")
    ) {
      continue;
    }
    if (
      fromForecast &&
      opexCouvertParPennylane &&
      m.date.slice(0, 7) < moisCourantManuels &&
      (m.categorie === "fournisseurs" ||
        m.categorie === "sous_traitants" ||
        m.categorie === "leasing" ||
        m.categorie === "loyer")
    ) {
      continue;
    }
    if (fromForecast && loyerCouvertParRecurrent) {
      const compte = String(m.compte || "").replace(/\D/g, "");
      if (
        m.categorie === "loyer" ||
        /^61321|^61410/.test(compte) ||
        /sci\s*reft|locations immobilières|charges locatives/i.test(m.libelle)
      ) {
        continue;
      }
    }
    const step =
      m.recurrence === "mensuel"
        ? 1
        : m.recurrence === "trimestriel"
          ? 3
          : m.recurrence === "personnalise"
            ? Math.max(1, m.recurrenceMois ?? 1)
            : 0;
    const fin = m.recurrenceFin && isValidIso(m.recurrenceFin) ? m.recurrenceFin : ctx.end;
    const tva = m.montantHt * m.tauxTva;
    const ttc = round2(m.montantHt + tva);
    const isEnveloppe = estEnveloppeManuel(m, e.reglages.enveloppes);
    const isPipeline = estPipelineCaManuel(m);
    for (let n = 0; n < 240; n++) {
      const date = step ? addMonthsIso(m.date, n * step) : m.date;
      if (n > 0 && (!step || date > fin)) break;
      if (date > ctx.end) break;
      const id = `man:${m.id}@${n}`;
      manuelOccs.push({ m, n, id, date, step, tva, ttc, isEnveloppe, isPipeline });
      if (isEnveloppe) {
        const mois = (m.dateEmission && isValidIso(m.dateEmission) ? m.dateEmission : date).slice(
          0,
          7,
        );
        enveloppeLignes.push({ key: id, mois, montantTtc: ttc });
      }
      if (isPipeline) {
        const mois = (m.dateEmission && isValidIso(m.dateEmission) ? m.dateEmission : date).slice(
          0,
          7,
        );
        pipelineLignes.push({ key: id, mois, montantTtc: ttc });
      }
    }
  }
  const enveloppeMeta = consommerEnveloppes(enveloppeLignes, achatsEngages);
  const caCouvert = caCouvertParMois({
    invoices: e.store.clientInvoices,
    projectedCaSnapshot: e.store.projectedCaSnapshot,
  });
  const pipelineMeta = consommerPipelineCa(pipelineLignes, caCouvert);
  const pipelinePrevu = pipelinePrevuParMois(pipelineLignes);

  // 6b. CA projeté ERP : une ligne d'encaissement par affaire (date / factor paramétrables).
  // Les factures Pennylane du même chantier / client mangent le projeté (évite AXIMUM en double).
  const couvertureCa = e.store.projectedCaSnapshot
    ? couvrirCaProjeteParFactures(
        buildProjectPilotageRows(e.store.projectedCaSnapshot),
        e.store.clientInvoices,
        e.store.projectedCaSnapshot.monthKey,
      )
    : null;
  {
    const snap = e.store.projectedCaSnapshot;
    const monthKey = snap?.monthKey;
    if (monthKey && couvertureCa) {
      const projects = buildProjectPilotageRows(snap);
      for (const p of projects) {
        const ht = couvertureCa.caRestantHt.get(p.id) ?? 0;
        if (!(ht > 0.5)) continue;
        const typeClient = classifyClient(p.client, r);
        const ttc = montantTtcCaProjete(ht, typeClient);
        if (!(ttc > 0.005)) continue;
        const id = fluxIdCaProjete(e.code, p.id, monthKey);
        const affacture = affactureCaProjete(p, r);
        const dateForce = dateEncaissementCaProjete(
          p.id,
          monthKey,
          r,
          delaiForType(typeClient, r),
        );
        pushClientReceipt(out, e, ctx, {
          id,
          source: "projection",
          libelle: `CA projeté : ${p.label}`,
          tiers: p.client || undefined,
          chantier: p.label,
          dateFacture: monthEndIso(`${monthKey}-01`),
          totalTtc: ttc,
          restantTtc: ttc,
          tauxTva: typeClient === "sous_traitance" ? 0 : 0.2,
          typeClient,
          affacture,
          statut: "probable",
          dateEncaissementForce: dateForce,
        });
      }
    }
  }

  // 6c. Reliquats d'affaires acceptés pour un mois futur (suggestions pipeline).
  // Montant = reste − CA projeté mois source ; sync auto si le mois cible a un CA officiel.
  for (const item of pipelineAffairesAEmettre({
    snapshot: e.store.projectedCaSnapshot,
    reglages: r,
    todayMonthKey: curMonth,
  })) {
    // Trop-plein de factures (après avoir mangé le CA projeté) réduit aussi la fin d'affaire.
    const surplusFacture = couvertureCa?.factureHtRestant.get(item.project.id) ?? 0;
    const pris = Math.min(surplusFacture, item.montantHt);
    const montantHt = Math.max(0, round2(item.montantHt - pris));
    if (couvertureCa && pris > 0.5) {
      couvertureCa.factureHtRestant.set(item.project.id, round2(surplusFacture - pris));
    }
    const typeClient = classifyClient(item.project.client, r);
    const ttc = ttcPipelineAffaire(montantHt, typeClient);
    if (!(ttc > 0.005)) continue;
    const id = fluxIdPipelineAffaire(e.code, item.project.id, item.monthKey);
    const dateForce = dateEncaissementCaProjete(
      item.project.id,
      item.monthKey,
      r,
      delaiForType(typeClient, r),
    );
    pushClientReceipt(out, e, ctx, {
      id,
      source: "projection",
      libelle: `Fin d'affaire : ${item.project.label}`,
      tiers: item.project.client || undefined,
      chantier: item.project.label,
      dateFacture: monthEndIso(`${item.monthKey}-01`),
      totalTtc: ttc,
      restantTtc: ttc,
      tauxTva: typeClient === "sous_traitance" ? 0 : 0.2,
      typeClient,
      affacture: item.affacture,
      statut: "hypothese",
      dateEncaissementForce: dateForce,
    });
  }

  // 7. Projection d'activité au-delà des factures émises (hypothèse).
  if (r.projectionActive) {
    const stats = computeProjectionStats(e, ctx.today);
    // DA + factures + enveloppes budget du mois : la projection ne couvre que le reste.
    const enveloppePrevuParMois = new Map<string, number>();
    for (const l of enveloppeLignes) {
      enveloppePrevuParMois.set(
        l.mois,
        round2((enveloppePrevuParMois.get(l.mois) ?? 0) + l.montantTtc),
      );
    }
    const achatsProjetes = (mk: string, estimation: number) =>
      Math.max(
        0,
        estimation -
          (achatsEngagesParMoisMap.get(mk) ?? 0) -
          (enveloppePrevuParMois.get(mk) ?? 0),
      );
    // Achats liés à la facturation réelle du mois en cours.
    const caMoisCourant = e.store.clientInvoices
      .filter((i) => (i.date || "").startsWith(curMonth))
      .reduce((s, i) => s + (i.amountTtc ?? 0), 0);
    if (caMoisCourant > 0 && stats.ratioAchats > 0) {
      const achats = achatsProjetes(curMonth, caMoisCourant * stats.ratioAchats);
      pushFlux(
        out,
        {
          id: `proj:${e.code}:achats@${curMonth}`,
          source: "projection",
          societeCode: e.code,
          sens: "sortie",
          categorie: "fournisseurs",
          libelle: `Achats & sous-traitance liés à la facturation de ${curMonth.slice(5, 7)}/${curMonth.slice(0, 4)} (estim.)`,
          montant: round2(achats),
          montantHt: round2(achats / 1.2),
          tva: round2(achats * (1 - 1 / 1.2)),
          date: addDaysIso(monthEndIso(`${curMonth}-01`), r.projectionDelaiAchatsJours),
          statut: "probable",
        },
        e.ajustements,
        ctx,
      );
    }
    if (stats.caMensuelHt > 0) {
      for (const mk of futureMonths) {
        if (mk <= curMonth) continue;
        const factor = stats.saisonnalite[Number(mk.slice(5, 7))] ?? 1;
        const caHt = stats.caMensuelHt * factor;
        const dateFacture = monthEndIso(`${mk}-01`);
        // Parts brutes (avant netting pipeline), pour garder le mix.
        const parts: Array<{ type: TypeClient; ttc: number; tauxTva: number }> = [];
        let caTtcBrut = 0;
        for (const type of ["sous_traitance", "public", "prive"] as TypeClient[]) {
          const share = stats.mix[type];
          if (share < 0.005) continue;
          const ht = caHt * share;
          // Sous-traitance BTP : TVA autoliquidée par le donneur d'ordre.
          const tauxTva = type === "sous_traitance" ? 0 : 0.2;
          const ttc = ht * (1 + tauxTva);
          caTtcBrut += ttc;
          parts.push({ type, ttc, tauxTva });
        }
        // Manuels pipeline du mois mangent la projection (évite doublon).
        const caTtcMois = caProjectionNet(caTtcBrut, pipelinePrevu.get(mk) ?? 0);
        const ratioCa = caTtcBrut > 0.005 ? caTtcMois / caTtcBrut : 0;
        for (const part of parts) {
          const ttc = round2(part.ttc * ratioCa);
          if (!(ttc > 0.005)) continue;
          pushClientReceipt(out, e, ctx, {
            id: `proj:${e.code}:${part.type}@${mk}`,
            source: "projection",
            libelle: `Facturation projetée ${mk.slice(5, 7)}/${mk.slice(0, 4)} : ${part.type === "sous_traitance" ? "sous-traitance" : part.type === "public" ? "marchés publics" : "privé"}`,
            dateFacture,
            totalTtc: ttc,
            restantTtc: ttc,
            tauxTva: part.tauxTva,
            typeClient: part.type,
            affacture: false,
            statut: "hypothese",
          });
        }
        if (stats.ratioAchats > 0 && caTtcMois > 0.005) {
          const achats = achatsProjetes(mk, caTtcMois * stats.ratioAchats);
          pushFlux(
            out,
            {
              id: `proj:${e.code}:achats@${mk}`,
              source: "projection",
              societeCode: e.code,
              sens: "sortie",
              categorie: "fournisseurs",
              libelle: `Achats & sous-traitance projetés ${mk.slice(5, 7)}/${mk.slice(0, 4)}`,
              montant: round2(achats),
              montantHt: round2(achats / 1.2),
              tva: round2(achats - achats / 1.2),
              date: addDaysIso(dateFacture, r.projectionDelaiAchatsJours),
              statut: "hypothese",
            },
            e.ajustements,
            ctx,
          );
        }
      }
    }
  }

  // 8. Flux saisis à la main (occurrences préparées plus haut ; enveloppes / pipeline consommés).
  for (const occ of manuelOccs) {
    const { m, id, date, step, tva, ttc, isEnveloppe, isPipeline } = occ;
    const isClient =
      m.sens === "entree" &&
      (m.categorie === "marche_public" ||
        m.categorie === "prive" ||
        m.categorie === "sous_traitance");
    const pipeMeta = isPipeline ? pipelineMeta.get(id) : undefined;
    const montantPipe = pipeMeta ? pipeMeta.reste : ttc;
    if (isClient && m.affacture) {
      if (!(montantPipe > 0.005)) continue;
      const ratioPipe = ttc > 0 ? montantPipe / ttc : 1;
      pushClientReceipt(out, e, ctx, {
        id,
        source: "projection",
        libelle:
          pipeMeta && pipeMeta.engage > 0.005
            ? libellePipeline(pipeMeta, m.libelle || "Facture saisie")
            : m.libelle || "Facture saisie",
        chantier: m.chantier,
        dateFacture: date,
        totalTtc: round2((m.montantHt + tva) * ratioPipe),
        restantTtc: round2((m.montantHt + tva) * ratioPipe),
        tauxTva: m.tauxTva,
        typeClient:
          m.typeClient ??
          (m.categorie === "marche_public"
            ? "public"
            : m.categorie === "sous_traitance"
              ? "sous_traitance"
              : "prive"),
        affacture: true,
        statut: m.statut,
      });
      continue;
    }
    const meta = isEnveloppe ? enveloppeMeta.get(id) : pipeMeta;
    const montant = meta ? meta.reste : ttc;
    if (!(montant > 0.005)) continue;
    const ratio = ttc > 0 ? montant / ttc : 1;
    const statutFlux: typeof m.statut =
      m.statut === "hypothese" || m.statut === "probable"
        ? m.statut
        : date < ctx.today
          ? "realise"
          : m.statut;
    const baseLib = m.libelle || "Flux saisi";
    const libelle =
      isPipeline && pipeMeta && pipeMeta.engage > 0.005
        ? libellePipeline(pipeMeta, baseLib)
        : meta && meta.engage > 0.005 && isEnveloppe
          ? libelleEnveloppe(meta, baseLib)
          : baseLib;
    pushFlux(
      out,
      {
        id,
        editId: m.id,
        source: "manuel",
        societeCode: e.code,
        sens: m.sens,
        categorie: m.categorie,
        libelle,
        compte: m.compte,
        montant: round2(montant),
        montantHt: round2(m.montantHt * ratio),
        tva: round2(tva * ratio),
        date,
        dateFacture: m.dateEmission,
        statut: statutFlux,
        chantier: m.chantier,
        typeClient: m.typeClient,
        affacture: m.affacture,
        recurrent: step > 0,
        draggable: date >= ctx.today,
        montantOrigine: meta && meta.engage > 0.005 ? meta.prevu : undefined,
        enveloppe: isEnveloppe ? meta : undefined,
        pipeline: isPipeline ? pipeMeta : undefined,
      },
      e.ajustements,
      ctx,
    );
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Scénarios                                                           */
/* ------------------------------------------------------------------ */

export function scenarioParams(
  code: "base" | "pessimiste" | "optimiste",
  r: TresoReglages,
): ScenarioParams {
  if (code === "pessimiste")
    return { retardJours: r.pessimisteRetardJours, pertePct: r.pessimistePerteProbablePct };
  if (code === "optimiste") return { retardJours: -r.optimisteAvanceJours, pertePct: 0 };
  return { retardJours: 0, pertePct: 0 };
}

const CLIENT_CATS = new Set<FluxCategorie>(["marche_public", "prive", "sous_traitance"]);

export function applyScenario(
  flux: TresoFlux[],
  p: ScenarioParams,
  ctx: TresoContext,
): TresoFlux[] {
  if (!p.retardJours && !p.pertePct) return flux;
  return flux.map((f) => {
    if (f.statut === "realise" || f.source === "banque") return f;
    let g = f;
    if (g.sens === "entree" && CLIENT_CATS.has(g.categorie) && p.retardJours) {
      let date = addDaysIso(g.date, p.retardJours);
      if (date <= ctx.today) date = addDaysIso(ctx.today, 1);
      g = { ...g, date };
    }
    if (p.pertePct && (g.statut === "probable" || g.statut === "hypothese")) {
      // CA perdu : les achats projetés qui l'accompagnent disparaissent aussi.
      if (g.sens === "entree" || g.source === "projection")
        g = { ...g, montant: g.montant * (1 - p.pertePct), tva: g.tva * (1 - p.pertePct) };
    }
    return g;
  });
}

/* ------------------------------------------------------------------ */
/* TVA mensuelle                                                       */
/* ------------------------------------------------------------------ */

export function withTva(
  flux: TresoFlux[],
  reglagesByCode: Record<string, TresoReglages>,
  ctx: TresoContext,
): TresoFlux[] {
  const out = [...flux];
  const curMonth = ctx.today.slice(0, 7);
  const codes = new Set(flux.map((f) => f.societeCode));
  for (const code of codes) {
    const r = reglagesByCode[code] ?? DEFAULT_TRESO_REGLAGES;
    if (!r.tvaAuto) continue;
    const net = new Map<string, number>();
    for (const f of flux) {
      if (f.societeCode !== code || f.source === "banque" || f.statut === "realise") continue;
      const mk = f.date.slice(0, 7);
      if (mk < curMonth) continue;
      net.set(mk, (net.get(mk) ?? 0) + (f.sens === "entree" ? f.tva : -f.tva));
    }
    let credit = Math.max(0, r.tvaCreditInitial);
    for (const mk of monthKeysBetween(ctx.today, ctx.end)) {
      const due = (net.get(mk) ?? 0) - credit;
      if (due <= 0) {
        credit = -due;
        continue;
      }
      credit = 0;
      const date = addMonthsIso(`${mk}-01`, 1, r.tvaJourEcheance);
      if (date > ctx.end) continue;
      out.push({
        id: `tva:${code}@${mk}`,
        editId: `tva:${code}@${mk}`,
        source: "tva",
        societeCode: code,
        sens: "sortie",
        categorie: "tva",
        libelle: `TVA ${mk.slice(5, 7)}/${mk.slice(0, 4)} (collectée − déductible)`,
        montant: Math.round(due * 100) / 100,
        montantHt: Math.round(due * 100) / 100,
        tva: 0,
        date,
        dateOrigine: date,
        statut: "probable",
        draggable: false,
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Courbe de solde                                                      */
/* ------------------------------------------------------------------ */

export type TresoDay = {
  date: string;
  solde: number;
  bas: number;
  haut: number;
  encours: number;
  realise: boolean;
  entrees: number;
  sorties: number;
};

export type TresoTension = {
  id: string;
  debut: string;
  fin: string;
  dureeJours: number;
  creux: number;
  dateCreux: string;
  niveau: "seuil" | "zero";
  causes: TresoFlux[];
};

export type TresoTimeline = {
  days: TresoDay[];
  indexByDate: Map<string, number>;
  tensions: TresoTension[];
  pointBas: { date: string; solde: number } | null;
  premierSousSeuil: string | null;
  encoursMax: { date: string; montant: number };
  encoursJour: number;
  /** Premier jour couvert par le relevé (avant : pas de solde connu). */
  debutIdx: number;
};

const UNCERTAINTY: Record<FluxStatut, number> = {
  realise: 0,
  certain: 0.03,
  probable: 0.12,
  hypothese: 0.2,
};

export function computeTimeline(
  flux: TresoFlux[],
  ouverture: number,
  seuil: number,
  ctx: TresoContext,
): TresoTimeline {
  const n = diffDays(ctx.end, ctx.start) + 1;
  const dates: string[] = Array.from({ length: n }, (_, i) => addDaysIso(ctx.start, i));
  const indexByDate = new Map(dates.map((d, i) => [d, i]));
  const todayIdx = indexByDate.get(ctx.today) ?? 0;
  const realNet = new Float64Array(n);
  const prevNet = new Float64Array(n);
  const inn = new Float64Array(n);
  const outt = new Float64Array(n);
  const varAdd = new Float64Array(n);
  const encoursDelta = new Float64Array(n + 1);

  let firstRealIdx = todayIdx;
  for (const f of flux) {
    const i = indexByDate.get(f.date);
    if (i == null) continue;
    if (f.statut === "realise" && i < firstRealIdx) firstRealIdx = i;
    const v = f.sens === "entree" ? f.montant : -f.montant;
    if (f.statut === "realise") realNet[i] = realNet[i]! + v;
    else prevNet[i] = prevNet[i]! + v;
    if (v > 0) inn[i] = inn[i]! + v;
    else outt[i] = outt[i]! + -v;
    if (i >= todayIdx && f.statut !== "realise") {
      const s = f.montant * UNCERTAINTY[f.statut];
      varAdd[i] = varAdd[i]! + s * s;
    }
    if (f.financement) {
      const a = indexByDate.get(f.financement.debut);
      const b = indexByDate.get(f.financement.fin) ?? (f.financement.fin > ctx.end ? n : undefined);
      if (a != null && b != null && b > a) {
        encoursDelta[a] = encoursDelta[a]! + f.financement.montant;
        encoursDelta[b] = encoursDelta[b]! - f.financement.montant;
      }
    }
  }

  // Le solde Pennylane du jour inclut déjà le réalisé du jour : on remonte le temps
  // en retranchant le réalisé, puis on projette le prévisionnel vers l'avant.
  const solde = new Float64Array(n);
  solde[todayIdx] = ouverture + prevNet[todayIdx]!;
  let back = ouverture;
  for (let i = todayIdx - 1; i >= 0; i--) {
    back -= realNet[i + 1]!;
    solde[i] = back;
  }
  for (let i = todayIdx + 1; i < n; i++) solde[i] = solde[i - 1]! + prevNet[i]! + realNet[i]!;

  let variance = 0;
  let encours = 0;
  const days: TresoDay[] = dates.map((date, i) => {
    encours += encoursDelta[i]!;
    if (i >= todayIdx) variance += varAdd[i]!;
    const sigma = Math.sqrt(variance);
    return {
      date,
      solde: solde[i]!,
      bas: solde[i]! - sigma,
      haut: solde[i]! + sigma,
      encours,
      realise: i < todayIdx,
      entrees: inn[i]!,
      sorties: outt[i]!,
    };
  });

  const futur = days.slice(todayIdx);
  const pointBas = futur.length
    ? futur.reduce((m, d) => (d.solde < m.solde ? d : m), futur[0]!)
    : null;
  const encoursMaxDay = futur.reduce(
    (m, d) => (d.encours > m.encours ? d : m),
    futur[0] ?? days[0]!,
  );

  const tensions: TresoTension[] = [];
  let i = todayIdx;
  while (i < n) {
    if (days[i]!.solde >= seuil) {
      i++;
      continue;
    }
    const s = i;
    let minI = i;
    while (i < n && days[i]!.solde < seuil) {
      if (days[i]!.solde < days[minI]!.solde) minI = i;
      i++;
    }
    const debut = days[s]!.date;
    const dateCreux = days[minI]!.date;
    const fenetre = addDaysIso(debut, -30);
    const causes = flux
      .filter(
        (f) =>
          f.sens === "sortie" && f.date >= fenetre && f.date <= dateCreux && f.statut !== "realise",
      )
      .sort((a, b) => b.montant - a.montant)
      .slice(0, 3);
    tensions.push({
      id: `t-${debut}`,
      debut,
      fin: days[Math.min(i, n - 1)]!.date,
      dureeJours: i - s,
      creux: days[minI]!.solde,
      dateCreux,
      niveau: days[minI]!.solde < 0 ? "zero" : "seuil",
      causes,
    });
  }

  return {
    days,
    indexByDate,
    tensions,
    pointBas: pointBas ? { date: pointBas.date, solde: pointBas.solde } : null,
    premierSousSeuil: tensions[0]?.debut ?? null,
    encoursMax: { date: encoursMaxDay.date, montant: encoursMaxDay.encours },
    encoursJour: days[todayIdx]?.encours ?? 0,
    debutIdx: firstRealIdx,
  };
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                       */
/* ------------------------------------------------------------------ */

export type TresoModel = {
  ctx: TresoContext;
  baseFlux: TresoFlux[];
  /** Solde bancaire + compte de réserve. */
  ouverture: number;
  /** Part de l'ouverture qui se trouve sur le compte de réserve. */
  reserve: number;
  seuil: number;
  plafond: number;
  seuilAlerteAffacturage: number;
};

export function buildTresoModel(entites: EntiteInput[], ctx: TresoContext): TresoModel {
  const baseFlux = entites.flatMap((e) =>
    appliquerRepartitions(buildEntiteFlux(e, ctx), e.reglages.repartitions, ctx),
  );
  return {
    ctx,
    baseFlux,
    ouverture: entites.reduce(
      (s, e) => s + (e.store.bankBalance ?? 0) + soldeReserve(e, ctx.today),
      0,
    ),
    reserve: entites.reduce((s, e) => s + soldeReserve(e, ctx.today), 0),
    seuil: entites.reduce((s, e) => s + e.reglages.seuilConfort, 0),
    plafond: entites.reduce((s, e) => s + e.reglages.affacturagePlafond, 0),
    seuilAlerteAffacturage: entites.reduce((s, e) => s + e.reglages.affacturageSeuilAlerte, 0),
  };
}

export function runScenario(
  model: TresoModel,
  flux: TresoFlux[],
  params: ScenarioParams,
  reglagesByCode: Record<string, TresoReglages>,
): { flux: TresoFlux[]; timeline: TresoTimeline } {
  const scen = withTva(applyScenario(flux, params, model.ctx), reglagesByCode, model.ctx);
  return { flux: scen, timeline: computeTimeline(scen, model.ouverture, model.seuil, model.ctx) };
}
