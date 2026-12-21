/**
 * Alignement décaissements Nov/Déc 2026 (Excel `decaissements-nov-dec-2026` ∩ App).
 * Ids `align:…` : upsert à chaque chargement Gestion tréso.
 *
 * Illumination 125 k€ : volontairement absente — remplacée par les DA Noël dans l’Excel.
 */
import type { TresoFluxManuel } from "@/finance/lib/treso/types";

/** Socle P&L 601 Forecast (HT). Cash TTC = ×1,2 ; enveloppe consommée par DA/factures. */
export const ACHATS_SOCLE_601_HT = 12_000;

export const TRESO_ALIGNEMENT_DECAISSEMENTS: TresoFluxManuel[] = [
  // —— Novembre ——
  {
    id: "align:MESELEC:601000000:2026-11",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Achats matières & fournitures — socle budget 601 (nov)",
    compte: "601000000",
    montantHt: ACHATS_SOCLE_601_HT,
    tauxTva: 0.2,
    date: "2026-11-30",
    recurrence: "ponctuel",
    statut: "hypothese",
  },
  {
    id: "align:MESELEC:exaco:2026-11",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Honoraires - EXACO (nov)",
    compte: "622602000",
    montantHt: 2_000,
    tauxTva: 0.2,
    date: "2026-11-30",
    recurrence: "ponctuel",
    statut: "probable",
  },
  {
    id: "align:MESELEC:sal-ext:mohammed:2026-11",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "salaires",
    libelle: "Salaire externe — Mohammed (Said Rahmani)",
    compte: "641000000",
    montantHt: 2_500,
    tauxTva: 0,
    date: "2026-11-05",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:sal-ext:boulben:2026-11",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "salaires",
    libelle: "Salaire externe — Arnaud Boulben",
    compte: "641000000",
    montantHt: 1_000,
    tauxTva: 0,
    date: "2026-11-05",
    recurrence: "ponctuel",
    statut: "certain",
  },

  // —— Décembre ——
  {
    id: "align:MESELEC:601000000:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Achats matières & fournitures — socle budget 601 (déc)",
    compte: "601000000",
    montantHt: ACHATS_SOCLE_601_HT,
    tauxTva: 0.2,
    date: "2026-12-15",
    recurrence: "ponctuel",
    statut: "hypothese",
  },
  /**
   * Statut `certain` : hors enveloppe budget (sinon les DA Noël « mangent »
   * Elexiyom / RMS / NDF et le cash Excel disparaît des Stats).
   */
  {
    id: "align:MESELEC:elexiyom:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "sous_traitants",
    libelle: "ELEXIYOM 2 (déc)",
    compte: "604130000",
    montantHt: 50_000,
    tauxTva: 0,
    date: "2026-12-31",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:boulben:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "sous_traitants",
    libelle: "EURL Boulben (déc)",
    compte: "604050000",
    montantHt: 6_900,
    tauxTva: 0,
    date: "2026-12-31",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:rms:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Honoraires - RMS ENERGIES (déc)",
    compte: "622605000",
    montantHt: 50_000,
    tauxTva: 0,
    date: "2026-12-31",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:ndf:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Notes de frais (prévision Excel)",
    compte: "625100000",
    montantHt: 7_600,
    tauxTva: 0,
    date: "2026-12-31",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:apporteur:rex:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Apporteur Affaire REX",
    compte: "622600000",
    montantHt: 8_400,
    tauxTva: 0,
    date: "2026-12-15",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:apporteur:colombes:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Apporteur Affaire Colombes",
    compte: "622600000",
    montantHt: 39_600,
    tauxTva: 0,
    date: "2026-12-31",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:sal-ext:mohammed:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "salaires",
    libelle: "Salaire externe — Mohammed (Said Rahmani)",
    compte: "641000000",
    montantHt: 2_500,
    tauxTva: 0,
    date: "2026-12-05",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:sal-ext:boulben:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "salaires",
    libelle: "Salaire externe — Arnaud Boulben",
    compte: "641000000",
    montantHt: 1_000,
    tauxTva: 0,
    date: "2026-12-05",
    recurrence: "ponctuel",
    statut: "certain",
  },
  {
    id: "align:MESELEC:sal-ext:cisse:2026-12",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "salaires",
    libelle: "Salaire externe — Cisse Lagane",
    compte: "641000000",
    montantHt: 3_900,
    tauxTva: 0,
    date: "2026-12-15",
    recurrence: "ponctuel",
    statut: "certain",
  },
];

/**
 * C/C Boultam 49 k : déjà émis via flux `cca` — ne pas dupliquer en manuel.
 * Lignes cash Excel (Elexiyom, RMS, NDF, Boulben, apporteurs) : `certain` pour
 * ne pas être absorbées par l’enveloppe DA Noël.
 */
export const TRESO_ALIGNEMENT_SUPPRIMER_IDS = [
  "fcst:MESELEC:601000000:2026-11",
  "fcst:MESELEC:601000000:2026-12",
  "fcst:MESELEC:622602000:2026-11",
  "align:MESELEC:illumination:2026-12",
  "align:MESELEC:cca:boultam:2026-12",
] as const;

/** Ids cash à forcer hors enveloppe (même si un override réglages existait). */
export const TRESO_ALIGNEMENT_CASH_IDS = TRESO_ALIGNEMENT_DECAISSEMENTS.filter(
  (m) => m.statut === "certain",
).map((m) => m.id);
