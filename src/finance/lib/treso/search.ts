/** Recherche unifiée de la Gestion tréso : flux prévus, factures (y compris payées), banque, salariés. */

import type { DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import { buildProjectPilotageRows } from "@/finance/lib/projectedCa";
import {
  isSupplierArchived,
  isSupplierCreditNote,
  supplierDisplayName,
  supplierOpenAmount,
} from "@/finance/lib/supplierInvoiceState";
import { fluxIdCaProjete, resumeCaProjete } from "@/finance/lib/treso/caProjete";
import { addDaysIso, diffDays, isValidIso } from "@/finance/lib/treso/dates";
import { etatPaiementsFournisseurs, type ReglementFacture } from "@/finance/lib/treso/paiementsPrepares";
import {
  CATEGORY_BY_ID,
  type FluxSens,
  type TresoFlux,
  type TresoFluxManuel,
} from "@/finance/lib/treso/types";

export type RechercheType =
  | "client"
  | "fournisseur"
  | "salarie"
  | "banque"
  | "manuel"
  | "prevision"
  | "chantier";

export const RECHERCHE_TYPES: Array<{ id: RechercheType; label: string }> = [
  { id: "client", label: "Clients" },
  { id: "fournisseur", label: "Fournisseurs" },
  { id: "salarie", label: "Salariés" },
  { id: "banque", label: "Banque" },
  { id: "manuel", label: "Saisies manuelles" },
  { id: "prevision", label: "Autres prévisions" },
  { id: "chantier", label: "CA projeté" },
];

export type RechercheTon = "ok" | "attente" | "alerte" | "neutre";

export type RechercheResultat = {
  id: string;
  type: RechercheType;
  /** « Facture client », « Mouvement bancaire », « Salaire net »… */
  nature: string;
  societeCode: string;
  /** Date de tri et d'affichage (encaissement / paiement prévu, sinon date de facture). */
  date: string;
  sens: FluxSens;
  /** TTC, toujours positif (signé via sens). */
  montant: number;
  titre: string;
  detail?: string | undefined;
  statut: string;
  ton: RechercheTon;
  chantier?: string | undefined;
  numero?: string | undefined;
  dateFacture?: string | undefined;
  echeance?: string | undefined;
  montantTotal?: number | undefined;
  resteDu?: number | undefined;
  /** Facture fournisseur payée : débit bancaire retrouvé. */
  reglement?: ReglementFacture | undefined;
  /** Flux de la frise liés (ouverture du panneau de détail). */
  fluxIds: string[];
  /** true = un clic ouvre directement le panneau de la frise. */
  ouvrirDirect: boolean;
  /** Navigation hors frise (ex. /chantiers pour le total CA projeté). */
  href?: string | undefined;
  /** Affaire CA projeté ERP → panneau détail (date / factor). */
  caProjectId?: string | undefined;
  texte: string;
  montants: number[];
};

export type RechercheEntite = {
  code: string;
  store: DafStore;
  manuels: TresoFluxManuel[];
};

const HORIZON_SOCIAL_JOURS = 95;

export function normaliser(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** « 1021 », « 1 021,80 », « 1.021,80 », « -350 € » → montant ; null si ce n'est pas un nombre. */
export function parseMontant(q: string): { valeur: number; decimales: boolean } | null {
  let s = q.replace(/[\s\u00a0\u202f€]/g, "").replace(/^[+\-−]/, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+([.,]\d{1,2})?$/.test(s)) return null;
  const valeur = Number(s.replace(",", "."));
  if (!Number.isFinite(valeur)) return null;
  return { valeur, decimales: /[.,]/.test(s) };
}

function montantCorrespond(m: number, cible: { valeur: number; decimales: boolean }): boolean {
  const a = Math.abs(m);
  if (cible.decimales) return Math.abs(a - cible.valeur) < 0.005;
  return Math.trunc(a) === cible.valeur || Math.round(a) === cible.valeur;
}

function texteDe(...parts: Array<string | number | undefined | null>): string {
  return normaliser(parts.filter((p) => p != null && p !== "").join(" "));
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function statutClient(status: string | undefined): "paye" | "annule" | "ouvert" {
  const s = (status || "").toLowerCase();
  if (s === "cancelled" || s === "canceled" || s === "annule") return "annule";
  if (s === "paye" || s === "paid") return "paye";
  return "ouvert";
}

function statutFacture(
  etat: "paye" | "annule" | "ouvert",
  reste: number,
  total: number,
  echeance: string | undefined,
  today: string,
  sens: FluxSens,
): { statut: string; ton: RechercheTon } {
  if (etat === "annule") return { statut: "Annulée", ton: "neutre" };
  if (etat === "paye" || reste <= 0.005) return { statut: "Payée", ton: "ok" };
  if (echeance && isValidIso(echeance) && echeance < today)
    return { statut: `En retard · ${diffDays(today, echeance)} j`, ton: "alerte" };
  if (reste < total - 0.01) return { statut: "Payée en partie", ton: "attente" };
  return { statut: sens === "entree" ? "À encaisser" : "À payer", ton: "attente" };
}

function tonFlux(f: TresoFlux): RechercheTon {
  if (f.statut === "realise") return "ok";
  if (f.statut === "hypothese") return "neutre";
  return "attente";
}

/** Index de recherche, construit à partir des flux calculés et des données brutes Pennylane. */
export function construireIndexRecherche(
  entites: RechercheEntite[],
  flux: TresoFlux[],
  today: string,
): RechercheResultat[] {
  const out: RechercheResultat[] = [];

  const parEditId = new Map<string, TresoFlux[]>();
  const fluxBanque = new Set<string>();
  const socialParSalarie = new Map<string, TresoFlux[]>();
  const push = (map: Map<string, TresoFlux[]>, k: string, f: TresoFlux) => {
    const l = map.get(k);
    if (l) l.push(f);
    else map.set(k, [f]);
  };
  for (const f of flux) {
    if (f.source === "banque") {
      fluxBanque.add(f.id);
      continue;
    }
    push(parEditId, f.editId.replace(/:rg$/, ""), f);
    const soc = /^soc:([^:]+):(?:net|charges):(.+)@\d{4}-\d{2}$/.exec(f.id);
    if (soc) push(socialParSalarie, `${soc[1]}:${soc[2]}`, f);
  }
  const trier = (l: TresoFlux[] | undefined) =>
    [...(l ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  for (const { code, store, manuels } of entites) {
    // Factures clients, payées comprises.
    for (const inv of store.clientInvoices) {
      const total = inv.amountTtc ?? inv.amountHt ?? 0;
      const etat = statutClient(inv.status);
      const reste = etat === "ouvert" ? (inv.remainingAmountTtc ?? total) : 0;
      if (!(total > 0.005) && !(reste > 0.005)) continue;
      const lies = trier(parEditId.get(`ci:${code}:${inv.pennylaneId ?? inv.id}`));
      const { statut, ton } = inv.archived
        ? { statut: "Archivée", ton: "neutre" as const }
        : inv.status === "garantie" && reste > 0.005
          ? { statut: "Retenue de garantie", ton: "attente" as const }
          : statutFacture(etat, reste, total, inv.dueDate, today, "entree");
      const prochain = lies.find((f) => f.date >= today) ?? lies[0];
      const chantier = inv.chantier || inv.chantierCode;
      out.push({
        id: `rch:ci:${code}:${inv.id}`,
        type: "client",
        nature: "Facture client",
        societeCode: code,
        date: (
          (reste > 0.005 ? (prochain?.date ?? inv.dueDate) : undefined) ||
          inv.date ||
          inv.dueDate ||
          today
        ).slice(0, 10),
        sens: "entree",
        montant: round2(reste > 0.005 ? reste : total),
        titre: inv.client || "Client",
        detail: [inv.number, chantier].filter(Boolean).join(" · "),
        statut,
        ton,
        chantier,
        numero: inv.number,
        dateFacture: inv.date,
        echeance: inv.dueDate,
        montantTotal: total,
        resteDu: round2(reste),
        fluxIds: lies.map((f) => f.id),
        ouvrirDirect: lies.length > 0,
        texte: texteDe(
          inv.client,
          inv.number,
          chantier,
          inv.chantierCode,
          inv.product,
          inv.comment,
          inv.contact,
          code,
          "client facture",
        ),
        montants: [total, reste, inv.amountHt ?? 0].filter((m) => m > 0),
      });
    }

    // Factures fournisseurs, payées comprises ; archivées masquées si un doublon actif existe.
    const clefFournisseur = (inv: SupplierInvoice) =>
      `${normaliser(supplierDisplayName(inv) || "")}|${normaliser(inv.number || "")}`;
    const actives = new Set(
      store.supplierInvoices.filter((i) => !isSupplierArchived(i) && i.number).map(clefFournisseur),
    );
    const paiements = etatPaiementsFournisseurs(store, today);
    const prepares = new Set(paiements.prepares.map((i) => i.pennylaneId ?? i.id));
    const vus = new Set<string>();
    for (const inv of store.supplierInvoices) {
      const pid = inv.pennylaneId ?? inv.id;
      if (vus.has(pid)) continue;
      vus.add(pid);
      const archivee = isSupplierArchived(inv);
      if (archivee && inv.number && actives.has(clefFournisseur(inv))) continue;
      const avoir = isSupplierCreditNote(inv);
      const total = Math.abs(inv.amountTtc ?? inv.amountHt ?? 0);
      const reste = Math.abs(supplierOpenAmount(inv));
      if (!(total > 0.005) && !(reste > 0.005)) continue;
      const nom = supplierDisplayName(inv);
      const lies = trier(parEditId.get(`si:${code}:${pid}`));
      const sens: FluxSens = avoir ? "entree" : "sortie";
      const { statut, ton } = archivee
        ? { statut: "Archivée", ton: "neutre" as const }
        : prepares.has(pid)
          ? { statut: "Paiement préparé", ton: "attente" as const }
          : avoir && reste > 0.005
            ? { statut: "Avoir à imputer", ton: "attente" as const }
            : statutFacture(
                reste > 0.005 ? "ouvert" : "paye",
                reste,
                total,
                inv.dueDate,
                today,
                sens,
              );
      const prochain = lies.find((f) => f.date >= today) ?? lies[0];
      const libelleUtile =
        inv.label && !/\(label g[ée]n[ée]r[ée]\)\s*$/i.test(inv.label) ? inv.label : undefined;
      out.push({
        id: `rch:si:${code}:${inv.id}`,
        type: "fournisseur",
        nature: avoir ? "Avoir fournisseur" : "Facture fournisseur",
        societeCode: code,
        date: (
          (reste > 0.005 ? (prochain?.date ?? inv.dueDate) : undefined) ||
          inv.date ||
          inv.dueDate ||
          today
        ).slice(0, 10),
        sens,
        montant: round2(reste > 0.005 ? reste : total),
        titre: nom || "Fournisseur",
        detail: [inv.number, libelleUtile || inv.accountLabel].filter(Boolean).join(" · "),
        statut,
        ton,
        numero: inv.number,
        dateFacture: inv.date,
        echeance: inv.dueDate,
        montantTotal: total,
        resteDu: round2(reste),
        reglement: paiements.regles.get(pid),
        fluxIds: lies.map((f) => f.id),
        ouvrirDirect: lies.length > 0,
        texte: texteDe(
          nom,
          inv.number,
          inv.label,
          inv.accountLabel,
          inv.accountNumber,
          code,
          avoir ? "fournisseur avoir" : "fournisseur facture",
        ),
        montants: [total, reste, Math.abs(inv.amountHt ?? 0)].filter((m) => m > 0),
      });
    }

    // Mouvements bancaires, un par un.
    for (const tx of store.bankTransactions ?? []) {
      if (!tx.amount || !isValidIso(tx.date)) continue;
      const date = tx.date.slice(0, 10);
      const sens: FluxSens = tx.amount > 0 ? "entree" : "sortie";
      const label = tx.label || "Opération bancaire";
      const fluxId = `bk:${code}:${tx.id}`;
      const lie = fluxBanque.has(fluxId);
      out.push({
        id: `rch:bk:${code}:${tx.id}`,
        type: "banque",
        nature: sens === "entree" ? "Encaissement bancaire" : "Décaissement bancaire",
        societeCode: code,
        date,
        sens,
        montant: round2(Math.abs(tx.amount)),
        titre: label,
        statut: "Réalisé",
        ton: "ok",
        fluxIds: lie ? [fluxId] : [],
        ouvrirDirect: lie,
        texte: texteDe(tx.label, code, "banque"),
        montants: [Math.abs(tx.amount)],
      });
    }

    // Fiches salariés + leurs prochains paiements.
    for (const line of store.payrollLines) {
      const nom = line.fullName?.trim();
      if (!nom) continue;
      const lies = trier(socialParSalarie.get(`${code}:${line.id}`));
      const prochain = lies[0];
      const sorti = line.exitDate && isValidIso(line.exitDate) && line.exitDate < today;
      out.push({
        id: `rch:sal:${code}:${line.id}`,
        type: "salarie",
        nature: "Salarié",
        societeCode: code,
        date: prochain?.date ?? (sorti ? line.exitDate!.slice(0, 10) : today),
        sens: "sortie",
        montant: round2(line.netMonthly || prochain?.montant || 0),
        titre: nom,
        detail: [line.category, line.sector, "net mensuel"].filter(Boolean).join(" · "),
        statut: !line.active || sorti ? "Sorti" : "Actif",
        ton: !line.active || sorti ? "neutre" : "ok",
        fluxIds: lies.slice(0, 6).map((f) => f.id),
        ouvrirDirect: false,
        texte: texteDe(nom, line.category, line.sector, line.status, code, "salarie"),
        montants: [line.netMonthly].filter((m) => m > 0),
      });
    }

    // Flux prévus (saisies, récurrents, social, TVA, projections…), hors factures et banque.
    const idsManuels = new Set(manuels.map((m) => m.id));
    const manuelsDejaIndexes = new Set<string>();
    for (const f of flux) {
      if (f.societeCode !== code) continue;
      if (
        f.source === "banque" ||
        f.source === "facture_client" ||
        f.source === "facture_fournisseur" ||
        f.source === "retenue"
      )
        continue;
      if (f.source === "social" && f.date > addDaysIso(today, HORIZON_SOCIAL_JOURS)) continue;
      const manuel = f.source === "manuel" || idsManuels.has(f.editId) || /^man:/.test(f.editId);
      const budgetFcst = manuel && f.editId.startsWith("fcst:");
      if (manuel) manuelsDejaIndexes.add(f.editId);
      const type: RechercheType = manuel
        ? "manuel"
        : f.source === "social"
          ? "salarie"
          : "prevision";
      const categorie = CATEGORY_BY_ID[f.categorie]?.label ?? "";
      out.push({
        id: `rch:fx:${f.id}`,
        type,
        nature: budgetFcst ? "Budget forecast" : manuel ? "Saisie manuelle" : categorie,
        societeCode: code,
        date: f.date,
        sens: f.sens,
        montant: f.montant,
        titre: f.tiers || f.libelle,
        detail: [
          f.compte,
          f.tiers && f.tiers !== f.libelle ? f.libelle : undefined,
          f.chantier,
          categorie,
        ]
          .filter(Boolean)
          .join(" · "),
        statut: f.statut === "realise" ? "Réalisé" : "Prévu",
        ton: tonFlux(f),
        chantier: f.chantier,
        fluxIds: [f.id],
        ouvrirDirect: true,
        texte: texteDe(
          f.libelle,
          f.tiers,
          f.chantier,
          f.numero,
          f.compte,
          categorie,
          budgetFcst ? "budget forecast fcst" : undefined,
          code,
        ),
        montants: [f.montant, f.montantHt].filter((m) => m > 0),
      });
    }

    // Lignes budget / saisies pas encore émises en flux (ex. fcst hors horizon moteur).
    for (const m of manuels) {
      if (manuelsDejaIndexes.has(m.id)) continue;
      if (!m.date || m.date.length < 10) continue;
      const ttc = round2(m.montantHt * (1 + (m.tauxTva || 0)));
      if (!(ttc > 0.005)) continue;
      const budgetFcst = m.id.startsWith("fcst:");
      const categorie = CATEGORY_BY_ID[m.categorie]?.label ?? "";
      out.push({
        id: `rch:man:${m.id}`,
        type: "manuel",
        nature: budgetFcst ? "Budget forecast" : "Saisie manuelle",
        societeCode: code,
        date: m.date.slice(0, 10),
        sens: m.sens,
        montant: ttc,
        titre: m.libelle,
        detail: [m.compte, categorie].filter(Boolean).join(" · "),
        statut: "Prévu",
        ton: "attente",
        chantier: m.chantier,
        fluxIds: [`man:${m.id}@0`],
        ouvrirDirect: true,
        texte: texteDe(
          m.libelle,
          m.compte,
          m.chantier,
          categorie,
          budgetFcst ? "budget forecast fcst" : undefined,
          code,
        ),
        montants: [ttc, m.montantHt].filter((x) => x > 0),
      });
    }

    // CA projeté ERP (snapshot Suivi / Pilotage chantiers).
    const snap = store.projectedCaSnapshot;
    const resume = resumeCaProjete(snap);
    if (!resume) continue;
    const moisLabel = resume.monthKey;
    out.push({
      id: `rch:ca:${code}:${resume.monthKey}`,
      type: "chantier",
      nature: "CA projeté ERP",
      societeCode: code,
      date: `${resume.monthKey}-01`,
      sens: "entree",
      montant: resume.caProjeteMoisTtc,
      titre: `CA projeté · ${moisLabel}`,
      detail: `${resume.nbProjets} affaires · HT ${resume.caProjeteMoisHt.toLocaleString("fr-FR")} € · alimente la projection tréso`,
      statut: "Prévu",
      ton: "attente",
      fluxIds: [],
      ouvrirDirect: false,
      href: "/finance/chantiers",
      texte: texteDe(
        "CA projeté",
        "ca projete",
        "production",
        "pilotage",
        "chantiers",
        moisLabel,
        code,
      ),
      montants: [resume.caProjeteMoisHt, resume.caProjeteMoisTtc].filter((m) => m > 0),
    });
    for (const p of buildProjectPilotageRows(snap)) {
      if (!(p.caProjeteMoisHt > 0.5)) continue;
      out.push({
        id: `rch:ca:${code}:${p.id}`,
        type: "chantier",
        nature: "CA projeté ERP",
        societeCode: code,
        date: `${resume.monthKey}-01`,
        sens: "entree",
        montant: round2(p.caProjeteMoisHt * 1.2),
        titre: p.label,
        detail: [p.client, p.secteur, `Projeté HT ${p.caProjeteMoisHt.toLocaleString("fr-FR")} €`]
          .filter(Boolean)
          .join(" · "),
        statut: p.statut || "Prévu",
        ton: "attente",
        chantier: p.label,
        fluxIds: [fluxIdCaProjete(code, p.id, resume.monthKey)],
        ouvrirDirect: false,
        caProjectId: p.id,
        texte: texteDe(
          "CA projeté",
          "ca projete",
          p.label,
          p.client,
          p.secteur,
          p.lieu,
          "chantier",
          "production",
          code,
        ),
        montants: [p.caProjeteMoisHt, p.caProjeteMoisHt * 1.2].filter((m) => m > 0),
      });
    }
  }

  if (!out.some((r) => r.type === "chantier")) {
    const code = entites[0]?.code ?? "MESELEC";
    out.push({
      id: `rch:ca:${code}:vide`,
      type: "chantier",
      nature: "CA projeté ERP",
      societeCode: code,
      date: today,
      sens: "entree",
      montant: 0,
      titre: "CA projeté — non synchronisé",
      detail:
        "Le CA live Suivi ne remonte pas tout seul : Actualiser (ou Valider le mois) dans Suivi, puis Sync « Pilotage chantiers » ici",
      statut: "Manquant",
      ton: "alerte",
      fluxIds: [],
      ouvrirDirect: false,
      href: "/finance/reglages",
      texte: texteDe("CA projeté", "ca projete", "production", "pilotage", "chantiers", code),
      montants: [],
    });
  }
  return out;
}

/**
 * Filtre l'index : tous les mots doivent apparaître (accents / casse ignorés) ; un nombre
 * est aussi comparé aux montants. À venir d'abord (date croissante), puis passé récent.
 * Les correspondances exactes de montant passent devant.
 */
export function rechercher(
  index: RechercheResultat[],
  requete: string,
  today: string,
): RechercheResultat[] {
  const q = normaliser(requete);
  if (q.length < 2) return [];
  const montantGlobal = parseMontant(requete);
  const mots = q.split(" ").map((m) => ({ m, montant: parseMontant(m) }));
  const scores = new Map<string, number>();
  const res: RechercheResultat[] = [];
  for (const r of index) {
    const parMontant =
      montantGlobal != null && r.montants.some((m) => montantCorrespond(m, montantGlobal));
    const parTexte =
      parMontant ||
      mots.every(
        ({ m, montant }) =>
          r.texte.includes(m) ||
          (montant != null &&
            m.length >= 3 &&
            r.montants.some((x) => montantCorrespond(x, montant))),
      );
    if (!parMontant && !parTexte) continue;
    scores.set(r.id, parMontant ? 1 : 0);
    res.push(r);
  }
  return res.sort((a, b) => {
    const s = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
    if (s) return s;
    const fa = a.date >= today;
    const fb = b.date >= today;
    if (fa !== fb) return fa ? -1 : 1;
    return fa ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
  });
}
