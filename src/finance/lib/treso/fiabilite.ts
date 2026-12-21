import type { DafStore } from "@/finance/lib/dafTypes";
import { addMonthsIso, diffDays } from "@/finance/lib/treso/dates";
import { associerComptesSalaries, comptesSalaries } from "@/finance/lib/treso/comptesSalaries";
import {
  montantsSuspectsDoublon,
  nomsFournisseurProches,
} from "@/finance/lib/treso/demandesAchat";
import {
  creancesDouteuses,
  estVirementReserve,
  soldeReserve,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { detecterRecurrences, recurrenceEnManuel } from "@/finance/lib/treso/recurrences";
import type { TresoFlux, TresoFluxManuel } from "@/finance/lib/treso/types";

export type AjoutFlux = Omit<TresoFluxManuel, "id">;

/** Contrôles de fiabilité : le solde et le prévisionnel affichés sont-ils dignes de confiance ? */

export type NiveauControle = "ok" | "attention" | "critique";

export type ControleItem = {
  label: string;
  detail?: string | undefined;
  montant?: number;
  /** Flux à ajouter au prévisionnel d'un clic. */
  ajout?: AjoutFlux;
};

export type Controle = {
  id: string;
  societeCode: string;
  niveau: NiveauControle;
  titre: string;
  detail: string;
  /** Montant concerné, en valeur absolue. */
  montant?: number;
  items?: ControleItem[];
  /** Ce qu'il faut faire pour lever le point. */
  action?: {
    label: string;
    href?: string;
    sync?: boolean;
    /** Ouvre les réglages de la trésorerie (échéanciers). */
    reglages?: boolean;
    ajout?: AjoutFlux[];
  };
};

export type RapportFiabilite = {
  niveau: NiveauControle;
  controles: Controle[];
  /** Points non conformes (hors « ok »). */
  aTraiter: Controle[];
};

const HEURE = 3_600_000;
const RANG: Record<NiveauControle, number> = { ok: 0, attention: 1, critique: 2 };

function moisPrecedents(today: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n; i >= 1; i--) out.push(addMonthsIso(today, -i, 1).slice(0, 7));
  return out;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function num(v: string | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

const fmtMois = (mk: string) =>
  new Date(`${mk}-01T00:00:00Z`).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** Ancienneté de la dernière synchronisation Pennylane. */
export function controleSync(code: string, store: DafStore, now: number): Controle {
  const iso = store.lastSyncAt;
  const t = iso ? new Date(iso).getTime() : Number.NaN;
  const heures = Number.isNaN(t) ? Number.POSITIVE_INFINITY : (now - t) / HEURE;
  const niveau: NiveauControle = heures > 72 ? "critique" : heures > 24 ? "attention" : "ok";
  const depuis = !Number.isFinite(heures)
    ? "jamais synchronisé"
    : heures < 1
      ? "synchronisé il y a moins d'une heure"
      : heures < 48
        ? `synchronisé il y a ${Math.floor(heures)} h`
        : `synchronisé il y a ${Math.floor(heures / 24)} j`;
  return {
    id: `sync:${code}`,
    societeCode: code,
    niveau,
    titre: niveau === "ok" ? "Banque à jour" : "Banque pas à jour",
    detail: `Pennylane ${depuis}.`,
    ...(niveau === "ok" ? {} : { action: { label: "Synchroniser", sync: true } }),
  };
}

/**
 * Banque et comptabilité : mouvements bancaires du mois contre mouvements des comptes 512
 * de la balance. Un écart = opérations non comptabilisées (ou balance pas rafraîchie).
 */
export function controleRapprochement(code: string, store: DafStore, today: string): Controle {
  const tb = store.trialBalanceRowsByMonth ?? {};
  const mois = [...moisPrecedents(today, 3), today.slice(0, 7)];
  const items: ControleItem[] = [];
  let ecartMax = 0;
  let compares = 0;
  for (const mk of mois) {
    const rows = (tb[mk] ?? []).filter((r) =>
      (r.formatted_number || r.number || "").startsWith("512"),
    );
    if (!rows.length) continue;
    const compta = rows.reduce((s, r) => s + num(r.debits) - num(r.credits), 0);
    const banque = (store.bankTransactions ?? [])
      .filter((t) => t.date?.startsWith(mk))
      .reduce((s, t) => s + (t.amount || 0), 0);
    compares++;
    const ecart = banque - compta;
    if (Math.abs(ecart) >= 1) {
      ecartMax = Math.max(ecartMax, Math.abs(ecart));
      items.push({
        label: fmtMois(mk),
        detail: `banque ${Math.round(banque)} € · compta ${Math.round(compta)} €`,
        montant: Math.abs(ecart),
      });
    }
  }
  if (!compares) {
    return {
      id: `rappro:${code}`,
      societeCode: code,
      niveau: "attention",
      titre: "Comptabilité non disponible",
      detail: "Pas de balance Pennylane pour comparer la banque et les comptes 512.",
      action: { label: "Sync complète", sync: true },
    };
  }
  const niveau: NiveauControle = !items.length ? "ok" : ecartMax >= 5000 ? "critique" : "attention";
  return {
    id: `rappro:${code}`,
    societeCode: code,
    niveau,
    titre: niveau === "ok" ? "Banque et compta concordent" : "Banque et compta divergent",
    detail:
      niveau === "ok"
        ? `Mouvements identiques sur les ${compares} derniers mois.`
        : "Des opérations bancaires ne sont pas comptabilisées (ou l'inverse).",
    ...(items.length ? { montant: ecartMax, items } : {}),
  };
}

/** Mois précédent anormalement peu chargé : saisie comptable pas terminée. */
export function controleCloture(code: string, store: DafStore, today: string): Controle | null {
  const tbm = store.trialBalanceByMonth ?? {};
  const [precedent] = moisPrecedents(today, 1);
  const cur = precedent ? tbm[precedent] : undefined;
  if (!precedent || !cur) return null;
  const historique = moisPrecedents(today, 7)
    .slice(0, 6)
    .map((mk) => tbm[mk]?.charges ?? 0)
    .filter((v) => v > 0);
  if (historique.length < 3) return null;
  const habituel = median(historique);
  const ratio = habituel > 0 ? cur.charges / habituel : 1;
  const nonClos = ratio < 0.5;
  return {
    id: `cloture:${code}`,
    societeCode: code,
    niveau: nonClos ? "attention" : "ok",
    titre: nonClos ? `${capitalize(fmtMois(precedent))} pas clôturé` : "Mois précédent clôturé",
    detail: nonClos
      ? `${Math.round(cur.charges / 1000)} k€ de charges comptabilisées contre ${Math.round(habituel / 1000)} k€ habituellement : résultat et budget de ce mois ne sont pas fiables.`
      : `Charges de ${fmtMois(precedent)} dans la norme des 6 derniers mois.`,
    ...(nonClos ? { montant: habituel - cur.charges } : {}),
  };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Dette sociale : connue (Pennylane / pilotage) et planifiée dans les échéanciers ? */
export function controleDetteSociale(e: EntiteInput, flux: TresoFlux[]): Controle | null {
  const code = e.code;
  const dette = (e.store.socialDebt ?? []).filter((d) => d.amount > 0);
  const plans = (e.reglages.echeanciers ?? []).filter(
    (x) => x.nature === "dette_sociale" && x.montant > 0,
  );
  if (!dette.length && !plans.length) return null;
  const declaree = dette.reduce((s, d) => s + d.amount, 0);
  const planifiee = plans.reduce((s, x) => s + x.montant, 0);
  const aVenir = flux
    .filter((f) => f.societeCode === code && f.id.startsWith(`dette:${code}:`))
    .reduce((s, f) => s + f.montant, 0);
  if (!plans.length) {
    return {
      id: `dette:${code}`,
      societeCode: code,
      niveau: "critique",
      titre: "Dette sociale absente du prévisionnel",
      detail: `${e.store.socialDebtDateLabel || "Dette sociale"} : ces arriérés ne sont pas échelonnés, le point bas est surestimé d'autant.`,
      montant: declaree,
      items: dette.map((d) => ({ label: d.organism, montant: d.amount })),
      action: { label: "Planifier en quelques secondes", reglages: true },
    };
  }
  const items = plans.map((x) => ({
    label: x.libelle,
    detail: x.nbEcheances > 1 ? `en ${x.nbEcheances} fois` : "en une fois",
    montant: x.montant,
  }));
  if (declaree > planifiee + 1) {
    return {
      id: `dette:${code}`,
      societeCode: code,
      niveau: "attention",
      titre: "Dette sociale planifiée en partie",
      detail: `Pennylane indique ${Math.round(declaree)} € de dette sociale, ${Math.round(planifiee)} € sont échelonnés.`,
      montant: declaree - planifiee,
      items,
      action: { label: "Compléter", reglages: true },
    };
  }
  return {
    id: `dette:${code}`,
    societeCode: code,
    niveau: "ok",
    titre: "Dette sociale planifiée",
    detail: `${Math.round(planifiee / 100) / 10} k€ échelonnés, dont ${Math.round(aVenir / 100) / 10} k€ encore à payer.`,
    montant: planifiee,
    items,
  };
}

/** Comptes courants repris tels quels de l'import Excel : à vérifier (doublons, sens). */
export function controleCcaPilotage(e: EntiteInput, today: string): Controle | null {
  if (!e.reglages.ccaDepuisPilotage) return null;
  const curMonth = today.slice(0, 7);
  const futurs = (e.store.ccaForecast ?? []).filter((c) => c.monthKey >= curMonth && c.amount > 0);
  if (!futurs.length) return null;
  const vus = new Map<string, number>();
  for (const c of futurs) {
    const cle = `${c.accountNumber}|${c.monthKey}|${c.kind}|${c.amount}`;
    vus.set(cle, (vus.get(cle) ?? 0) + 1);
  }
  const doublons = [...vus.values()].some((n) => n > 1);
  const parCompte = new Map<string, number>();
  for (const c of futurs) {
    const label = `${c.kind === "apport" ? "Apport" : "Remboursement"} ${c.accountLabel}`;
    parCompte.set(label, (parCompte.get(label) ?? 0) + c.amount);
  }
  return {
    id: `cca:${e.code}`,
    societeCode: e.code,
    niveau: doublons ? "critique" : "attention",
    titre: doublons ? "Comptes courants en double" : "Comptes courants repris de l'Excel",
    detail: doublons
      ? "Le plan importé du pilotage contient des lignes en double : remplacez-le par vos échéanciers."
      : "Plan importé du pilotage Excel : vérifiez-le ou remplacez-le par vos échéanciers.",
    montant: futurs.reduce((s, c) => s + c.amount, 0),
    items: [...parCompte.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, montant]) => ({ label, montant })),
    action: { label: "Remplacer par mes échéanciers", reglages: true },
  };
}

/** Dépenses mensuelles vues en banque mais absentes du prévisionnel. */
export function controleRecurrences(
  e: EntiteInput,
  flux: TresoFlux[],
  today: string,
): Controle | null {
  const list = detecterRecurrences(e, flux, today);
  if (!list.length) return null;
  const ajouts = list.map(recurrenceEnManuel);
  return {
    id: `recurrences:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${list.length} dépense${list.length > 1 ? "s" : ""} mensuelle${list.length > 1 ? "s" : ""} non prévue${list.length > 1 ? "s" : ""}`,
    detail: "Vues en banque au moins 3 mois sur les 4 derniers, mais absentes du prévisionnel.",
    montant: list.reduce((s, r) => s + r.montant, 0),
    items: list.map((r, i) => ({
      label: r.libelle,
      detail: `vers le ${r.jour} du mois`,
      montant: r.montant,
      ajout: ajouts[i]!,
    })),
    action: {
      label: `Ajouter ${list.length > 1 ? `les ${list.length}` : ""} chaque mois`,
      ajout: ajouts,
    },
  };
}

/** Clients facturés sans délai de paiement convenu : le délai par défaut s'applique. */
export function controleDelaisClients(e: EntiteInput): Controle | null {
  const termes = new Set(
    e.store.clientTerms.filter((t) => t.active !== false).map((t) => norm(t.clientName)),
  );
  // Avec l'échéance Pennylane, le délai convenu ne sert qu'aux factures qui n'en ont pas.
  const echeancePennylane = e.reglages.utiliserEcheancePennylane;
  const parClient = new Map<string, number>();
  for (const inv of e.store.clientInvoices) {
    if (inv.archived || inv.status === "paye") continue;
    if (echeancePennylane && inv.dueDate) continue;
    const restant = inv.remainingAmountTtc ?? inv.amountTtc ?? 0;
    if (restant <= 0.005) continue;
    const nom = (inv.client || "").trim();
    if (!nom || termes.has(norm(nom))) continue;
    parClient.set(nom, (parClient.get(nom) ?? 0) + restant);
  }
  if (!parClient.size) return null;
  const items = [...parClient.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, montant]) => ({ label, montant }));
  const total = items.reduce((s, i) => s + i.montant, 0);
  return {
    id: `delais:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${items.length} client${items.length > 1 ? "s" : ""} sans délai convenu`,
    detail:
      "Le délai par défaut du type de client s'applique : renseignez le délai convenu dans les conditions clients.",
    montant: total,
    items,
  };
}

function norm(s: string | undefined): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Factures ouvertes sans date d'échéance : placées au jugé. */
export function controleSansEcheance(e: EntiteInput): Controle | null {
  const items: ControleItem[] = [];
  for (const inv of e.store.clientInvoices) {
    if (inv.archived || inv.status === "paye" || inv.dueDate) continue;
    const restant = inv.remainingAmountTtc ?? inv.amountTtc ?? 0;
    if (restant > 0.005)
      items.push({ label: inv.client || "Client", detail: inv.number, montant: restant });
  }
  for (const inv of e.store.supplierInvoices) {
    if (inv.archived || inv.dueDate) continue;
    const restant = inv.remainingAmountTtc ?? 0;
    if (restant > 0.005)
      items.push({
        label: inv.supplier || "Fournisseur",
        detail: inv.number ? `fournisseur · ${inv.number}` : "fournisseur",
        montant: restant,
      });
  }
  if (!items.length) return null;
  return {
    id: `echeance:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${items.length} facture${items.length > 1 ? "s" : ""} sans échéance`,
    detail: "Leur date de paiement est estimée : renseignez l'échéance dans Pennylane.",
    montant: items.reduce((s, i) => s + (i.montant ?? 0), 0),
    items: items.sort((a, b) => (b.montant ?? 0) - (a.montant ?? 0)),
  };
}

/** Créances très anciennes écartées du prévisionnel. */
export function controleCreancesEcartees(e: EntiteInput, today: string): Controle | null {
  const list = creancesDouteuses(e, today);
  if (!list.length) return null;
  return {
    id: `douteuses:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${list.length} créance${list.length > 1 ? "s" : ""} écartée${list.length > 1 ? "s" : ""}`,
    detail: `Échues depuis plus de ${e.reglages.creanceExclusionJours} j : litige à traiter ou paiement non lettré dans Pennylane.`,
    montant: list.reduce((s, c) => s + c.montant, 0),
    items: list.map((c) => ({
      label: c.client,
      detail: `${c.numero ? `${c.numero} · ` : ""}${diffDays(today, c.echeance)} j de retard`,
      montant: c.montant,
    })),
  };
}

/** Demandes d'achat dont l'échéance théorique est passée sans facture Pennylane : raté possible. */
export function controleDemandesSansFacture(e: EntiteInput, flux: TresoFlux[]): Controle | null {
  const list = flux.filter(
    (f) => f.societeCode === e.code && f.source === "demande_achat" && f.joursRetard,
  );
  if (!list.length) return null;
  const n = list.length;
  return {
    id: `demandes:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${n} demande${n > 1 ? "s" : ""} d'achat sans facture`,
    detail:
      "Échéance théorique passée sans facture du fournisseur dans Pennylane : facture à réclamer, ou demande à solder dans Suivi. Gardées dans le prévisionnel à J+7.",
    montant: list.reduce((s, f) => s + f.montant, 0),
    items: [...list]
      .sort((a, b) => (b.joursRetard ?? 0) - (a.joursRetard ?? 0))
      .map((f) => ({
        label: f.tiers || f.libelle,
        detail: `${f.numero ? `${f.numero} · ` : ""}${f.joursRetard} j après l'échéance théorique`,
        montant: f.montant,
      })),
  };
}

/**
 * Demande d'achat encore projetée alors qu'une facture Pennylane du même fournisseur
 * (noms proches) et d'un montant voisin est déjà au prévisionnel : risque de doublon.
 */
export function controleDoublonsDemandeFacture(
  e: EntiteInput,
  flux: TresoFlux[],
): Controle | null {
  const das = flux.filter((f) => f.societeCode === e.code && f.source === "demande_achat");
  const facts = flux.filter(
    (f) => f.societeCode === e.code && f.source === "facture_fournisseur",
  );
  if (!das.length || !facts.length) return null;
  const used = new Set<string>();
  const items: ControleItem[] = [];
  for (const da of das) {
    const fa = facts.find(
      (f) =>
        !used.has(f.id) &&
        nomsFournisseurProches(da.tiers || da.libelle, f.tiers || f.libelle) &&
        montantsSuspectsDoublon(da.montant, f.montant),
    );
    if (!fa) continue;
    used.add(fa.id);
    items.push({
      label: da.tiers || da.libelle,
      detail: `DA ${da.montant.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} € · facture ${fa.tiers || fa.libelle} ${fa.montant.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} € — retirez la demande dans Suivi ou le flux en trop`,
      montant: da.montant,
    });
  }
  if (!items.length) return null;
  const n = items.length;
  return {
    id: `doublons-da:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${n} possible${n > 1 ? "s" : ""} doublon${n > 1 ? "s" : ""} demande / facture`,
    detail:
      "Une demande d'achat ERP et une facture Pennylane du même fournisseur (montant voisin) sont toutes deux au prévisionnel : risque de compter deux fois le même achat.",
    montant: items.reduce((s, i) => s + (i.montant ?? 0), 0),
    items,
  };
}

/** Compte de réserve : solde recalculé avec les virements depuis le dernier solde saisi. */
export function controleReserve(e: EntiteInput, today: string): Controle | null {
  const r = e.reglages.reserve;
  if (!r?.nom) return null;
  const solde = soldeReserve(e, today);
  const depuis = (e.store.bankTransactions ?? []).filter(
    (t) => (t.date || "").slice(0, 10) > r.soldeDate && estVirementReserve(r, t.label || ""),
  );
  const partis = depuis.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
  const revenus = depuis.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const age = diffDays(today, r.soldeDate);
  const niveau: NiveauControle = solde < -1 ? "critique" : age > 30 ? "attention" : "ok";
  return {
    id: `reserve:${e.code}`,
    societeCode: e.code,
    niveau,
    titre:
      niveau === "critique"
        ? `Réserve ${r.nom} négative`
        : niveau === "attention"
          ? `Solde ${r.nom} à confirmer`
          : `Réserve ${r.nom} suivie`,
    detail:
      niveau === "critique"
        ? `Plus de réinjections que de mises à l'abri depuis le solde saisi : corrigez le solde de ${r.nom}.`
        : `${Math.round(r.solde)} € au ${r.soldeDate.split("-").reverse().join("/")}, + ${Math.round(partis)} € mis à l'abri, − ${Math.round(revenus)} € réinjectés depuis.`,
    montant: Math.abs(solde),
    ...(niveau === "ok" ? {} : { action: { label: "Mettre à jour le solde", reglages: true } }),
  };
}

/**
 * Salariés Suivi sans compte 421 reconnu dans Pennylane : leurs virements ne sont rapprochés
 * que par le nom, et un net déjà payé peut rester au prévisionnel.
 */
export function controleComptesSalaries(code: string, store: DafStore): Controle | null {
  const comptes = comptesSalaries(store);
  if (!comptes.length) return null;
  const lies = associerComptesSalaries(store.payrollLines, comptes);
  const sans = store.payrollLines.filter((l) => l.active && !lies.has(l.id));
  if (!sans.length) return null;
  const n = sans.length;
  return {
    id: `comptes421:${code}`,
    societeCode: code,
    niveau: "attention",
    titre: `${n} salarié${n > 1 ? "s" : ""} sans compte 421`,
    detail:
      "Nom Suivi introuvable dans les comptes 421 de Pennylane : vérifier l'orthographe dans Suivi ou créer le compte du salarié.",
    items: sans.map((l) => ({ label: l.fullName })),
  };
}

/** Factures payées dans Pennylane sans débit en banque : virements préparés gardés au prévisionnel. */
export function controlePaiementsPrepares(e: EntiteInput, flux: TresoFlux[]): Controle | null {
  const list = flux.filter((f) => f.societeCode === e.code && f.paiementPrepare);
  if (!list.length) return null;
  const n = list.length;
  return {
    id: `prepares:${e.code}`,
    societeCode: e.code,
    niveau: "attention",
    titre: `${n} paiement${n > 1 ? "s" : ""} préparé${n > 1 ? "s" : ""} non débité${n > 1 ? "s" : ""}`,
    detail:
      "Payées dans Pennylane, mais aucun virement trouvé en banque : gardées au prévisionnel. Si une facture a été réglée depuis un autre compte, retirez-la depuis son détail.",
    montant: list.reduce((s, f) => s + f.montant, 0),
    items: [...list]
      .sort((a, b) => b.montant - a.montant)
      .map((f) => ({
        label: f.tiers || f.libelle,
        detail: [
          f.numero,
          f.dateFacture ? `facture du ${f.dateFacture.split("-").reverse().join("/")}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        montant: f.montant,
      })),
  };
}

/** Aucun prévisionnel de paie : salaires et charges absents. */
export function controlePaie(code: string, store: DafStore): Controle | null {
  if (store.payrollLines.length) return null;
  return {
    id: `paie:${code}`,
    societeCode: code,
    niveau: "critique",
    titre: "Pas de prévisionnel de paie",
    detail: "Salaires et charges sociales n'apparaissent pas dans le prévisionnel.",
    action: { label: "Ajouter le prévisionnel", href: "/finance/postes/social" },
  };
}

/** CA projeté Suivi manquant alors que la projection d'activité est active. */
export function controleCaProjete(code: string, store: DafStore, reglages: { projectionActive: boolean }): Controle | null {
  if (!reglages.projectionActive) return null;
  if (store.projectedCaSnapshot?.rows?.length) {
    return {
      id: `ca-projete:${code}`,
      societeCode: code,
      niveau: "ok",
      titre: "CA projeté ERP connecté",
      detail: `Snapshot ${store.projectedCaSnapshot.monthKey} · alimente la projection si CA forcé = 0.`,
      action: { label: "Voir chantiers", href: "/finance/chantiers" },
    };
  }
  if (code !== "MESELEC") return null;
  return {
    id: `ca-projete:${code}`,
    societeCode: code,
    niveau: "attention",
    titre: "CA projeté ERP absent",
    detail:
      "Dans Suivi : Actualiser (ou Valider le mois). Ici : Sync « Pilotage chantiers » pour alimenter la projection.",
    action: { label: "Ouvrir chantiers", href: "/finance/chantiers" },
  };
}

export function controlesFiabilite(
  entites: EntiteInput[],
  flux: TresoFlux[],
  today: string,
  now = Date.now(),
): RapportFiabilite {
  const controles: Controle[] = [];
  for (const e of entites) {
    const candidats = [
      controleSync(e.code, e.store, now),
      controleRapprochement(e.code, e.store, today),
      controleCloture(e.code, e.store, today),
      controlePaie(e.code, e.store),
      controleCaProjete(e.code, e.store, e.reglages),
      controleComptesSalaries(e.code, e.store),
      controleDetteSociale(e, flux),
      controleCcaPilotage(e, today),
      controleRecurrences(e, flux, today),
      controleReserve(e, today),
      controlePaiementsPrepares(e, flux),
      controleSansEcheance(e),
      controleDelaisClients(e),
      controleCreancesEcartees(e, today),
      controleDemandesSansFacture(e, flux),
      controleDoublonsDemandeFacture(e, flux),
    ];
    for (const c of candidats) if (c) controles.push(c);
  }
  regrouperSansMontant(controles);
  controles.sort((a, b) => RANG[b.niveau] - RANG[a.niveau]);
  const aTraiter = controles.filter((c) => c.niveau !== "ok");
  const niveau = aTraiter.reduce<NiveauControle>(
    (n, c) => (RANG[c.niveau] > RANG[n] ? c.niveau : n),
    "ok",
  );
  return { niveau, controles, aTraiter };
}

/**
 * Plusieurs sociétés : un même constat sans montant (banque pas à jour, pas de paie…)
 * n'apparaît qu'une fois, avec la liste des sociétés concernées.
 */
function regrouperSansMontant(controles: Controle[]) {
  const groupes = new Map<string, Controle>();
  for (let i = controles.length - 1; i >= 0; i--) {
    const c = controles[i]!;
    if (c.montant != null || c.items?.length) continue;
    const cle = `${c.id.split(":")[0]}|${c.niveau}|${c.titre}|${c.detail}`;
    const premier = groupes.get(cle);
    if (!premier) {
      groupes.set(cle, c);
      continue;
    }
    premier.societeCode = `${c.societeCode}, ${premier.societeCode}`;
    controles.splice(i, 1);
  }
}
