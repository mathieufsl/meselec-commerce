export type AoStatut =
  | "non_traite"
  | "analyse"
  | "en_cours"
  | "depose"
  | "gagne"
  | "perdu"
  | "abandonne"
  | "supprime";

export type BpuType = "bpu" | "dpgf";
export type BpuNiveau = "section" | "sous_section" | "ligne";
export type AoDocumentType =
  | "dce"
  | "rc"
  | "cctp"
  | "ae"
  | "dpgf"
  | "bpu"
  | "memoire"
  | "reponse"
  | "annexe"
  | "autre";
export type ProspectionStatut =
  | "a_contacter"
  | "en_cours"
  | "relance"
  | "gagne"
  | "perdu"
  | "inactif";

export type AoSecteurCode =
  | "EP"
  | "CFO_CFA"
  | "Illumination"
  | "VRD"
  | "Enedis"
  | "Hydraulique";

export type AoNatureMarche = "bail" | "travaux_neuf" | "autre";

export type AoPrestation = "pose" | "fourniture" | "autre";

export const AO_SECTEURS: AoSecteurCode[] = [
  "EP",
  "CFO_CFA",
  "Illumination",
  "VRD",
  "Enedis",
  "Hydraulique",
];

export const AO_SECTEUR_LABELS: Record<AoSecteurCode, string> = {
  EP: "EP",
  CFO_CFA: "CFO/CFA",
  Illumination: "Illumination",
  VRD: "VRD",
  Enedis: "Enedis",
  Hydraulique: "Hydraulique",
};

export const AO_NATURE_MARCHE_LABELS: Record<AoNatureMarche, string> = {
  bail: "Bail",
  travaux_neuf: "Travaux neuf",
  autre: "Autre",
};

export const AO_PRESTATION_LABELS: Record<AoPrestation, string> = {
  pose: "Pose",
  fourniture: "Fourniture",
  autre: "Autre",
};

export const AO_STATUTS: AoStatut[] = [
  "non_traite",
  "analyse",
  "en_cours",
  "depose",
  "gagne",
  "perdu",
  "abandonne",
];

export const AO_STATUT_LABELS: Record<AoStatut, string> = {
  non_traite: "Non traité",
  analyse: "Analyse",
  en_cours: "En cours",
  depose: "Déposé",
  gagne: "Gagné",
  perdu: "Perdu",
  abandonne: "Abandonné",
  supprime: "Supprimé",
};

export const AO_PIPELINE_COLUMNS: AoStatut[] = [
  "non_traite",
  "analyse",
  "en_cours",
  "depose",
  "gagne",
  "perdu",
];

export interface SocieteExploitation {
  id: string;
  code: string;
  nom: string;
  groupe?: string | null;
  erp_bridge_url: string | null;
  actif: boolean;
}

export interface Client {
  id: string;
  nom_entreprise: string;
  code_entreprise: string | null;
  agence: string | null;
  secteur: string | null;
  telephone: string | null;
  email: string | null;
}

export interface AoSecteur {
  id: string;
  ao_id: string;
  secteur: AoSecteurCode;
  nature_marche: AoNatureMarche;
  prestations: AoPrestation[];
  bail_duree_mois: number | null;
  bail_date_debut: string | null;
  bail_date_fin: string | null;
  created_at?: string;
  updated_at?: string;
}

export type AoVisiteStatut = "aucune" | "libre" | "obligatoire" | "faite";

export const AO_VISITE_LABELS: Record<AoVisiteStatut, string> = {
  aucune: "Aucune",
  libre: "Libre",
  obligatoire: "Obligatoire",
  faite: "Faite",
};

export interface AppelOffre {
  id: string;
  reference: string;
  titre: string;
  donneur_ordre_id: string | null;
  donneur_ordre_libre: string | null;
  type_marche: string | null;
  lieu: string | null;
  annonce_url?: string | null;
  date_publication: string | null;
  date_limite_depot: string | null;
  montant_estime: number | null;
  marche_pluriannuel: boolean;
  statut: AoStatut;
  societe_attribuee_id: string | null;
  sharepoint_url?: string | null;
  chantier_erp_id: string | null;
  handoff_at: string | null;
  notes: string | null;
  /** Heure limite de remise (HH:MM:SS), en complément de date_limite_depot. */
  heure_limite_depot?: string | null;
  /** Suivi interne (colonnes de la vue liste façon tableur). */
  chiffreur?: string | null;
  lots_pour_nous?: string | null;
  visite_statut?: AoVisiteStatut | null;
  visite_note?: string | null;
  certifs_exigees?: string | null;
  certifs_alerte?: boolean;
  created_at: string;
  updated_at: string;
  clients?: Client | null;
  societes_exploitation?: SocieteExploitation | null;
  ao_secteurs?: AoSecteur[];
}

export interface AoLot {
  id: string;
  ao_id: string;
  numero_lot: string;
  designation: string;
  montant_estime: number | null;
  ordre: number;
}

export interface AoDocument {
  id: string;
  ao_id: string;
  type: AoDocumentType;
  nom_fichier: string;
  fichier_url: string | null;
  storage_path: string | null;
  taille_octets: number | null;
  mime_type: string | null;
  version: number;
  notes: string | null;
  uploaded_by: string | null;
  uploaded_by_email: string | null;
  created_at: string;
}

export interface BpuCatalogue {
  id: string;
  nom: string;
  client_id: string | null;
  type: BpuType;
  poste_code: string | null;
  secteur: "EP" | "Tertiaire" | "Enedis" | null;
  source_fichier: string | null;
  actif: boolean;
  notes: string | null;
  ligne_count?: number;
}

export interface BpuLigne {
  id: string;
  catalogue_id: string;
  poste_code: string | null;
  numero_prix: string;
  designation: string;
  unite: string | null;
  pu_ht: number | null;
  niveau: BpuNiveau;
  parent_numero: string | null;
  ordre: number;
}

export interface AoReponse {
  id: string;
  ao_id: string;
  lot_id: string | null;
  catalogue_id: string | null;
  statut: "brouillon" | "finalise" | "depose";
  montant_retenu: number | null;
  libelle: string;
  source_fichier: string | null;
  version: number;
  notes: string | null;
  created_at?: string;
}

export interface AoReponseLigne {
  id: string;
  reponse_id: string;
  bpu_ligne_id: string | null;
  numero_prix: string;
  designation: string;
  unite: string | null;
  quantite: number;
  pu_ht: number;
  montant: number;
  ordre: number;
}

export interface MemoireTechnique {
  id: string;
  ao_id: string;
  version: number;
  titre: string;
  contenu_json: Record<string, unknown>;
  statut: "brouillon" | "valide";
}

export interface FournisseurCommercial {
  id: string;
  nom: string;
  specialites: string[];
  siret: string | null;
  contacts_json: Array<{ nom?: string; email?: string; tel?: string }>;
  notes: string | null;
  actif: boolean;
}

export interface ProspectionSuivi {
  id: string;
  commune_key: string;
  departement: string | null;
  qui_cible: string;
  statut: ProspectionStatut;
  prochaine_action: string | null;
  notes: string;
}

export type CeSituationJuridique =
  | "in_bonis"
  | "sauvegarde"
  | "redressement"
  | "liquidation";

export type CeStatut =
  | "detection"
  | "analyse"
  | "offre"
  | "negociation"
  | "closing"
  | "acquis"
  | "abandonne";

export const CE_SITUATIONS: CeSituationJuridique[] = [
  "in_bonis",
  "sauvegarde",
  "redressement",
  "liquidation",
];

export const CE_SITUATION_LABELS: Record<CeSituationJuridique, string> = {
  in_bonis: "In bonis",
  sauvegarde: "Sauvegarde",
  redressement: "Redressement",
  liquidation: "Liquidation",
};

export const CE_STATUTS: CeStatut[] = [
  "detection",
  "analyse",
  "offre",
  "negociation",
  "closing",
  "acquis",
  "abandonne",
];

export const CE_STATUT_LABELS: Record<CeStatut, string> = {
  detection: "Détection",
  analyse: "Analyse",
  offre: "Offre",
  negociation: "Négociation",
  closing: "Closing",
  acquis: "Acquis",
  abandonne: "Abandonné",
};

export interface CeDossier {
  id: string;
  reference: string;
  titre: string;
  nom_cible: string;
  situation_juridique: CeSituationJuridique;
  statut: CeStatut;
  lieu: string | null;
  activite: string | null;
  ca_estime: number | null;
  ebitda_estime: number | null;
  valorisation_estimee: number | null;
  effectif: number | null;
  interlocuteur: string | null;
  societe_acheteuse_id: string | null;
  date_detection: string | null;
  date_echeance_offre: string | null;
  date_closing_cible: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  societes_exploitation?: SocieteExploitation | null;
}

export interface ErpEmploye {
  id: string;
  nom: string;
  prenom: string;
  poste: string | null;
  secteur: string | null;
}
