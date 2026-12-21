/** Gestion tréso : « ligne de flottaison ». */

export type FluxSens = "entree" | "sortie";

export type FluxCategorieEntree =
  "marche_public" | "prive" | "sous_traitance" | "affacturage" | "apport" | "pret";

export type FluxCategorieSortie =
  | "salaires"
  | "charges_sociales"
  | "fournisseurs"
  | "sous_traitants"
  | "loyer"
  | "leasing"
  | "tva"
  | "is"
  | "emprunt"
  | "investissement";

export type FluxCategorie = FluxCategorieEntree | FluxCategorieSortie;

export type FluxStatut = "realise" | "certain" | "probable" | "hypothese";

export type FluxRecurrence = "ponctuel" | "mensuel" | "trimestriel" | "personnalise";

export type TypeClient = "public" | "prive" | "sous_traitance";

/** Origine d'un flux calculé. */
export type FluxSource =
  | "banque"
  | "facture_client"
  | "retenue"
  | "facture_fournisseur"
  | "demande_achat"
  | "social"
  | "recurrent"
  | "cca"
  | "projection"
  | "tva"
  | "manuel";

/** Flux saisi à la main (table daf_treso_flux, ref_id null). */
export type TresoFluxManuel = {
  id: string;
  societeCode: string;
  sens: FluxSens;
  categorie: FluxCategorie;
  libelle: string;
  /** N° compte PCG (grille Forecast / TCD). */
  compte?: string | undefined;
  montantHt: number;
  tauxTva: number;
  /**
   * Date d'échéance cash (encaissement / décaissement sur la frise).
   * C'est la date qui positionne le flux dans le prévisionnel.
   */
  date: string;
  /** Date d'émission (facture / engagement) — informative, hors frise. */
  dateEmission?: string | undefined;
  recurrence: FluxRecurrence;
  /** Pas en mois pour « personnalisé ». */
  recurrenceMois?: number | undefined;
  recurrenceFin?: string | undefined;
  statut: FluxStatut;
  chantier?: string | undefined;
  affacture?: boolean | undefined;
  typeClient?: TypeClient | undefined;
};

/** Ajustement posé sur un flux calculé (table daf_treso_flux, ref_id = id du flux). */
export type TresoFluxAjustement = {
  refId: string;
  societeCode: string;
  date?: string | undefined;
  /** Montant TTC saisi (ex. total DSN) : remplace le montant estimé du flux. */
  montant?: number | undefined;
  statut?: FluxStatut | undefined;
  affacture?: boolean | undefined;
  typeClient?: TypeClient | undefined;
  categorie?: FluxCategorie | undefined;
  chantier?: string | undefined;
  supprime?: boolean | undefined;
};

/** Override trésorerie pour une affaire du CA projeté ERP (Suivi). */
export type CaProjeteParam = {
  /** Date d'encaissement forcée (sinon délai BTP / factor selon les réglages). */
  dateEncaissement?: string | undefined;
  /** true = factor, false = banque ; absent = hérite client / ERP. */
  affacture?: boolean | undefined;
  /**
   * Mois cible d'une suggestion « fin d'affaire » (YYYY-MM).
   * Couplé à `pipelineAccepte` : inclure ou non le reliquat dans la tréso.
   */
  pipelineMois?: string | undefined;
  /** true = encaissement pipeline accepté ; false = refusé ; absent = en attente. */
  pipelineAccepte?: boolean | undefined;
  /** Montant HT forcé pour le pipeline (sinon reliquat calculé / CA projeté syncé). */
  pipelineMontantHt?: number | undefined;
};

/** Occurrence de flux positionnée sur la frise (montants TTC, signés via sens). */
export type TresoFlux = {
  id: string;
  /** Id de la ligne éditable : flux manuel ou ref à ajuster. */
  editId: string;
  source: FluxSource;
  societeCode: string;
  sens: FluxSens;
  categorie: FluxCategorie;
  libelle: string;
  tiers?: string | undefined;
  /** N° de compte PCG (comme Tréso Forecast Excel). */
  compte?: string | undefined;
  /** Libellé du compte / poste (Honoraires - EXACO, URSSAF…). */
  compteLabel?: string | undefined;
  /** Part n° index sur nb d'un flux payé en plusieurs fois. */
  repartition?: { index: number; nb: number } | undefined;
  /** Facture payée dans Pennylane sans débit en banque : virement préparé, pas encore sorti. */
  paiementPrepare?: boolean | undefined;
  /** TTC encaissé / décaissé (toujours positif). */
  montant: number;
  montantHt: number;
  tva: number;
  date: string;
  /** Date d'origine avant ajustement (drag). */
  dateOrigine: string;
  /** Montant estimé avant saisie manuelle (ex. charges DSN). */
  montantOrigine?: number | undefined;
  statut: FluxStatut;
  chantier?: string | undefined;
  typeClient?: TypeClient | undefined;
  affacture?: boolean | undefined;
  dateFacture?: string | undefined;
  /** Échéance Pennylane de la facture. */
  echeance?: string | undefined;
  /** Reste à payer TTC Pennylane (avant découpage retenue / affacturage). */
  resteDu?: number | undefined;
  /** Jours de retard à aujourd'hui (factures échues). */
  joursRetard?: number | undefined;
  numero?: string | undefined;
  /** Montant avancé par le factor (alimente l'encours jusqu'à l'échéance client). */
  financement?:
    { montant: number; debut: string; fin: string; quotite?: number | undefined } | undefined;
  /** false = non déplaçable (réalisé banque, TVA calculée). */
  draggable: boolean;
  ajuste?: boolean | undefined;
  recurrent?: boolean | undefined;
  /**
   * DA / facture hors enveloppe budget : s'ajoute aux 30 k prévus au lieu de les consommer.
   */
  horsEnveloppe?: boolean | undefined;
  /**
   * Ligne budget achats après consommation DA / factures.
   * `montant` = reliquat ; `montantOrigine` = prévu initial.
   */
  enveloppe?:
    | {
        prevu: number;
        engage: number;
        reste: number;
        horsBudget: number;
        engageMois: number;
        prevuMois: number;
      }
    | undefined;
  /**
   * Encaissement pipeline (hypothèse) après consommation CA projeté / factures.
   * Même forme que `enveloppe` ; `montant` = reliquat encore à porter.
   */
  pipeline?:
    | {
        prevu: number;
        engage: number;
        reste: number;
        horsBudget: number;
        engageMois: number;
        prevuMois: number;
      }
    | undefined;
};

/**
 * Échéancier saisi en une ligne : un montant payé (ou reçu) en N fois, à partir d'une date.
 * Sert aux arriérés sociaux, aux comptes courants d'associés, à tout plan de paiement.
 */
export type Echeancier = {
  id: string;
  nature: "dette_sociale" | "cca" | "autre";
  libelle: string;
  sens: FluxSens;
  categorie: FluxCategorie;
  /** Montant total TTC. */
  montant: number;
  nbEcheances: number;
  premiereDate: string;
  /** Mois entre deux échéances. */
  periodiciteMois: number;
};

/**
 * Compte où l'argent est mis à l'abri (saisies) puis réinjecté au fil des paiements.
 * Les virements avec lui sont internes : ils ne sont ni des achats ni des ventes.
 */
export type CompteReserve = {
  /** Nom tel qu'il apparaît dans les libellés bancaires (ex. « Boultame Holding »). */
  nom: string;
  /** Solde disponible pour la société à la date indiquée. */
  solde: number;
  soldeDate: string;
};

/** Part d'un flux réparti sur plusieurs dates (montant TTC). */
export type PartRepartition = { date: string; montant: number };

export type TresoReglages = {
  /** Version des défauts (migration des réglages déjà enregistrés). */
  version?: number;
  delaiPublicJours: number;
  delaiPriveJours: number;
  delaiSousTraitanceJours: number;
  /** true = échéance Pennylane prioritaire sur la règle de délai. */
  utiliserEcheancePennylane: boolean;
  /** Report des factures déjà échues (jours après aujourd'hui). */
  reportRetardJours: number;
  /** Factures échues depuis plus de N jours : sorties du prévisionnel (créances douteuses). 0 = jamais. */
  creanceExclusionJours: number;
  retenueGarantieTaux: number;
  retenueGarantieMois: number;
  retenueSurSousTraitance: boolean;
  /** Découper aussi 5 % des factures Pennylane non réglées (sinon : reste à payer tel quel). */
  retenueSurFacturesPennylane: boolean;
  affacturagePlafond: number;
  affacturageSeuilAlerte: number;
  affacturageQuotite: number;
  affacturageCommission: number;
  /** Frais annexes par facture (€). */
  affacturageFraisFixes: number;
  /**
   * Jours entre le dépôt factor validé (ou la facture si mode « facture ») et l'avance.
   * Après validation du dépôt dans Clients → avance à J+N (souvent 2).
   */
  affacturageDelaiJours: number;
  /** Versement du factor : à l'échéance de la facture (pilotage Excel) ou J+délai après facture / dépôt. */
  affacturageVersement: "echeance" | "facture";
  /** Libération de la retenue du factor, en jours après son versement. */
  affacturageLiberationJours: number;
  /** Clients affacturés (nom Pennylane → oui / non), prioritaire sur le pilotage Excel. */
  clientsAffactures: Record<string, boolean>;
  /**
   * Paramètres CA projeté ERP par affaire (projectId Suivi) :
   * date d'encaissement forcée + factor, chantier par chantier.
   */
  caProjeteParams: Record<string, CaProjeteParam>;
  /**
   * Ids de modèles de facture Pennylane (`customer_invoice_template.id`) = factor.
   * Ex. MESELEC : 714536 (banque = 242372).
   */
  modelesFactureFactor: number[];
  seuilConfort: number;
  tvaAuto: boolean;
  tvaJourEcheance: number;
  tvaCreditInitial: number;
  /** Jour du mois où sortent les salaires nets. */
  socialNetJour: number;
  /** true = nets du mois M versés le socialNetJour de M+1 (paie en début de mois suivant). */
  socialNetMoisSuivant: boolean;
  /** Jour du mois suivant où sortent les charges sociales (URSSAF, mutuelle…). */
  socialChargesJour: number;
  /** Projection de l'activité au-delà des factures émises. */
  projectionActive: boolean;
  /** 0 = moyenne réelle des 12 derniers mois Pennylane. */
  projectionCaMensuelHt: number;
  /** -1 = ratio calculé sur l'historique bancaire. */
  projectionRatioAchats: number;
  projectionDelaiAchatsJours: number;
  /** Type de client forcé par nom de client Pennylane. */
  typesClients: Record<string, TypeClient>;
  /** Plans de paiement saisis en une ligne (dette sociale, comptes courants…). */
  echeanciers: Echeancier[];
  /** false = comptes courants issus des échéanciers seulement (plan du pilotage Excel ignoré). */
  ccaDepuisPilotage: boolean;
  /** Compte de réserve (holding) : ajouté au solde, virements exclus des flux. */
  reserve: CompteReserve | null;
  /** Flux payés en plusieurs fois : id éditable du flux → parts. */
  repartitions: Record<string, PartRepartition[]>;
  /**
   * Flux (da:…, si:…) hors enveloppe budget : s'ajoutent au prévu au lieu de le consommer.
   */
  horsEnveloppe: Record<string, boolean>;
  /**
   * Override « cette ligne manuelle est / n'est pas une enveloppe ».
   * Absent = heuristique (hypothèse/probable sur fournisseurs & ST).
   */
  enveloppes: Record<string, boolean>;
  pessimisteRetardJours: number;
  pessimistePerteProbablePct: number;
  optimisteAvanceJours: number;
};

export const DEFAULT_TRESO_REGLAGES: TresoReglages = {
  delaiPublicJours: 120,
  delaiPriveJours: 60,
  delaiSousTraitanceJours: 45,
  utiliserEcheancePennylane: true,
  reportRetardJours: 15,
  creanceExclusionJours: 180,
  retenueGarantieTaux: 0.05,
  retenueGarantieMois: 12,
  retenueSurSousTraitance: true,
  retenueSurFacturesPennylane: false,
  affacturagePlafond: 400_000,
  affacturageSeuilAlerte: 300_000,
  affacturageQuotite: 0.8,
  affacturageCommission: 0.014,
  affacturageFraisFixes: 0,
  affacturageDelaiJours: 2,
  affacturageVersement: "echeance",
  affacturageLiberationJours: 30,
  clientsAffactures: {},
  caProjeteParams: {},
  // MESELEC — modèle « factor » Pennylane (vérifié F20261030316 vs F20261027310).
  modelesFactureFactor: [714536],
  seuilConfort: 20_000,
  tvaAuto: true,
  tvaJourEcheance: 24,
  tvaCreditInitial: 0,
  socialNetJour: 5,
  socialNetMoisSuivant: true,
  socialChargesJour: 15,
  projectionActive: true,
  projectionCaMensuelHt: 0,
  projectionRatioAchats: -1,
  projectionDelaiAchatsJours: 45,
  typesClients: {},
  echeanciers: [],
  ccaDepuisPilotage: true,
  reserve: null,
  repartitions: {},
  horsEnveloppe: {},
  enveloppes: {},
  pessimisteRetardJours: 30,
  pessimistePerteProbablePct: 0.2,
  optimisteAvanceJours: 15,
};

export type ScenarioCode = "base" | "pessimiste" | "optimiste";

export type ScenarioParams = {
  retardJours: number;
  pertePct: number;
};

/** Une teinte par grand poste ; les catégories d'une même famille n'en sont que des nuances. */
export type FluxFamille =
  "clients" | "factor" | "financement" | "personnel" | "achats" | "taxes" | "structure";

export const FAMILLES: Array<{ id: FluxFamille; label: string; sens: FluxSens; color: string }> = [
  { id: "clients", label: "Clients", sens: "entree", color: "#16a34a" },
  { id: "factor", label: "Factor", sens: "entree", color: "#7c3aed" },
  { id: "financement", label: "Apports & prêts", sens: "entree", color: "#0891b2" },
  { id: "personnel", label: "Personnel", sens: "sortie", color: "#dc2626" },
  { id: "achats", label: "Achats & sous-traitance", sens: "sortie", color: "#ea580c" },
  { id: "taxes", label: "Impôts & taxes", sens: "sortie", color: "#ca8a04" },
  { id: "structure", label: "Frais fixes & emprunts", sens: "sortie", color: "#57534e" },
];

export const FAMILLE_BY_ID = Object.fromEntries(FAMILLES.map((f) => [f.id, f])) as Record<
  FluxFamille,
  (typeof FAMILLES)[number]
>;

type CategorieDef<T extends FluxCategorie> = {
  id: T;
  label: string;
  color: string;
  famille: FluxFamille;
};

export const CATEGORIES_ENTREE: Array<CategorieDef<FluxCategorieEntree>> = [
  { id: "marche_public", label: "Facture marché public", color: "#15803d", famille: "clients" },
  { id: "prive", label: "Facture privé", color: "#22a35a", famille: "clients" },
  { id: "sous_traitance", label: "Sous-traitance", color: "#4fb879", famille: "clients" },
  { id: "affacturage", label: "Affacturage", color: "#7c3aed", famille: "factor" },
  { id: "apport", label: "Apport", color: "#0891b2", famille: "financement" },
  { id: "pret", label: "Prêt", color: "#0e7490", famille: "financement" },
];

export const CATEGORIES_SORTIE: Array<CategorieDef<FluxCategorieSortie>> = [
  { id: "salaires", label: "Salaires", color: "#dc2626", famille: "personnel" },
  { id: "charges_sociales", label: "Charges sociales", color: "#9f1239", famille: "personnel" },
  { id: "fournisseurs", label: "Fournisseurs", color: "#ea580c", famille: "achats" },
  { id: "sous_traitants", label: "Sous-traitants", color: "#b45309", famille: "achats" },
  { id: "tva", label: "TVA", color: "#ca8a04", famille: "taxes" },
  { id: "is", label: "IS", color: "#a16207", famille: "taxes" },
  { id: "loyer", label: "Loyer", color: "#57534e", famille: "structure" },
  { id: "leasing", label: "Leasing", color: "#78716c", famille: "structure" },
  { id: "emprunt", label: "Remboursement d'emprunt", color: "#3f3f46", famille: "structure" },
  { id: "investissement", label: "Investissement", color: "#a1a1aa", famille: "structure" },
];

export const ALL_CATEGORIES = [...CATEGORIES_ENTREE, ...CATEGORIES_SORTIE];

export const CATEGORY_BY_ID = Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c])) as Record<
  FluxCategorie,
  CategorieDef<FluxCategorie>
>;

export const STATUT_LABEL: Record<FluxStatut, string> = {
  realise: "Réalisé",
  certain: "Certain",
  probable: "Probable",
  hypothese: "Hypothèse",
};

/** Reste assez opaque pour ne pas changer la teinte ; l'hypothèse est dessinée en contour pointillé. */
export const STATUT_OPACITY: Record<FluxStatut, number> = {
  realise: 1,
  certain: 1,
  probable: 0.8,
  hypothese: 0.45,
};

export const TYPE_CLIENT_LABEL: Record<TypeClient, string> = {
  public: "Marché public",
  prive: "Privé",
  sous_traitance: "Sous-traitance",
};

export const SOURCE_LABEL: Record<FluxSource, string> = {
  banque: "Banque Pennylane",
  facture_client: "Facture client Pennylane",
  retenue: "Retenue de garantie",
  facture_fournisseur: "Facture fournisseur Pennylane",
  demande_achat: "Demande d'achat ERP",
  social: "Prévisionnel social",
  recurrent: "Prélèvement récurrent",
  cca: "Compte courant",
  projection: "Projection d'activité",
  tva: "TVA calculée",
  manuel: "Saisie manuelle",
};

/** Origine de la donnée : distingue le réalisé/calculé ERP de l'estimation. */
export type FluxOrigine = "reel" | "erp" | "estime" | "manuel";

export const SOURCE_ORIGINE: Record<FluxSource, FluxOrigine> = {
  banque: "reel",
  facture_client: "erp",
  facture_fournisseur: "erp",
  retenue: "erp",
  tva: "erp",
  cca: "erp",
  demande_achat: "estime",
  social: "estime",
  recurrent: "estime",
  projection: "estime",
  manuel: "manuel",
};

export const ORIGINE_LABEL: Record<FluxOrigine, string> = {
  reel: "Réalisé",
  erp: "Donnée Pennylane",
  estime: "Estimation",
  manuel: "Saisie manuelle",
};
