import { addMonthsIso, monthEndIso } from "@/finance/lib/treso/dates";
import {
  categorizeBankLabel,
  estVirementReserve,
  salariesRegex,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import type { FluxCategorie, TresoFlux, TresoFluxManuel } from "@/finance/lib/treso/types";

/**
 * Dépenses qui reviennent chaque mois en banque sans être prévues : on les propose
 * pour qu'elles entrent au prévisionnel en un clic, au lieu d'être saisies une à une.
 */
export type RecurrenceDetectee = {
  cle: string;
  societeCode: string;
  libelle: string;
  categorie: FluxCategorie;
  /** Montant mensuel typique (médiane), TTC. */
  montant: number;
  jour: number;
  /** Mois où la dépense apparaît, sur les 4 derniers mois complets. */
  mois: number;
  prochaineDate: string;
};

/** Gérées ailleurs dans le moteur (paie, URSSAF, TVA, IS) ou mouvements internes. */
const CATEGORIES_EXCLUES = new Set<FluxCategorie>(["salaires", "charges_sociales", "tva", "is"]);
const INTERNE = /factor|affacturage|virement interne|direct debit rejection|saisie|frais.{0,4}vir/i;
const BRUIT = new Set([
  "prlv",
  "prelevement",
  "sepa",
  "vir",
  "virement",
  "cb",
  "carte",
  "paiement",
  "facture",
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "pour",
  "ref",
  "sas",
  "sarl",
  "sa",
  "eurl",
  "fr",
  "europe",
  "france",
  "inst",
  "recu",
  "emis",
  "achat",
  "fac",
  "ftc",
  "num",
  "contrat",
  "client",
  "votre",
  "direct",
  "debit",
  "from",
  "meselec",
  "mestp",
  "mestertiaire",
  "xxx",
]);

function mots(label: string): string[] {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !BRUIT.has(t));
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function jourDansMois(mk: string, jour: number): string {
  const fin = Number(monthEndIso(`${mk}-01`).slice(8, 10));
  return `${mk}-${String(Math.min(jour, fin)).padStart(2, "0")}`;
}

export function detecterRecurrences(
  e: EntiteInput,
  fluxPrevus: TresoFlux[],
  today: string,
): RecurrenceDetectee[] {
  const curMonth = today.slice(0, 7);
  const fenetre = [4, 3, 2, 1].map((i) => addMonthsIso(today, -i, 1).slice(0, 7));
  const salaries = salariesRegex(e.store);

  type Groupe = {
    libelles: Map<string, number>;
    parMois: Map<string, number>;
    jours: number[];
    ceMois: boolean;
  };
  const groupes = new Map<string, Groupe>();
  for (const tx of e.store.bankTransactions ?? []) {
    if (!(tx.amount < 0) || !tx.date) continue;
    const mk = tx.date.slice(0, 7);
    if (!fenetre.includes(mk) && mk !== curMonth) continue;
    const label = tx.label || "";
    if (INTERNE.test(label) || estVirementReserve(e.reglages.reserve, label)) continue;
    const m = mots(label);
    if (!m.length) continue;
    const cle = m.slice(0, 3).join(" ");
    const g: Groupe = groupes.get(cle) ?? {
      libelles: new Map(),
      parMois: new Map(),
      jours: [],
      ceMois: false,
    };
    if (mk === curMonth) g.ceMois = true;
    else {
      g.parMois.set(mk, (g.parMois.get(mk) ?? 0) + Math.abs(tx.amount));
      g.jours.push(Number(tx.date.slice(8, 10)));
    }
    g.libelles.set(label, (g.libelles.get(label) ?? 0) + 1);
    groupes.set(cle, g);
  }

  // Déjà au prévisionnel : un flux à venir dont le libellé reprend les mêmes mots.
  const prevus = fluxPrevus
    .filter((f) => f.source !== "banque" && f.date >= today && f.societeCode === e.code)
    .map((f) => new Set(mots(f.libelle)));

  const out: RecurrenceDetectee[] = [];
  for (const [cle, g] of groupes) {
    const montants = fenetre.map((mk) => g.parMois.get(mk)).filter((v): v is number => v != null);
    // 3 mois sur 4, dont au moins un des deux derniers : la dépense est toujours active.
    if (montants.length < 3) continue;
    if (!g.parMois.has(fenetre[3]!) && !g.parMois.has(fenetre[2]!)) continue;
    const min = Math.min(...montants);
    const max = Math.max(...montants);
    if (min <= 0 || max / min > 1.5) continue;
    const libelle = [...g.libelles.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    const categorie = categorizeBankLabel(libelle, "sortie", [], salaries);
    if (CATEGORIES_EXCLUES.has(categorie)) continue;
    // Couvert si le premier mot (le nom du tiers) ou la moitié des mots est déjà au prévisionnel.
    const motsCle = cle.split(" ");
    const couvert = prevus.some(
      (p) => p.has(motsCle[0]!) || motsCle.filter((t) => p.has(t)).length * 2 >= motsCle.length,
    );
    if (couvert) continue;
    const jour = Math.round(median(g.jours));
    const ceMois = jourDansMois(curMonth, jour);
    const prochaineDate =
      !g.ceMois && ceMois >= today
        ? ceMois
        : jourDansMois(addMonthsIso(today, 1, 1).slice(0, 7), jour);
    out.push({
      cle,
      societeCode: e.code,
      libelle: libelle.trim(),
      categorie,
      montant: Math.round(median(montants) * 100) / 100,
      jour,
      mois: montants.length,
      prochaineDate,
    });
  }
  return out.sort((a, b) => b.montant - a.montant);
}

/** Flux manuel mensuel correspondant : statut « probable », sans TVA déductible (prudent). */
export function recurrenceEnManuel(r: RecurrenceDetectee): Omit<TresoFluxManuel, "id"> {
  return {
    societeCode: r.societeCode,
    sens: "sortie",
    categorie: r.categorie,
    libelle: r.libelle,
    montantHt: r.montant,
    tauxTva: 0,
    date: r.prochaineDate,
    recurrence: "mensuel",
    statut: "probable",
  };
}
