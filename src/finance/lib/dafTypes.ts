import { aggregateTbTotals, seedTrialBalanceRowsByMonth } from "@/finance/lib/pnlEngine";
import {
  createDefaultDashboardSnapshot,
  createEmptyDashboardSnapshot,
  DASHBOARD_TRESO_OPENING_BEFORE_JAN,
} from "@/finance/data/dashboardTableauDeBordSeed";
import {
  PILOTAGE_CCA_FORECAST,
  PILOTAGE_CLIENT_INVOICES,
  PILOTAGE_CLIENT_KPIS,
  PILOTAGE_PAYROLL_ASSUMPTIONS,
  PILOTAGE_PAYROLL_LINES,
  PILOTAGE_RECURRING_PAYMENTS,
  PILOTAGE_SOCIAL_DEBT,
  PILOTAGE_SOCIAL_DEBT_DATE_LABEL,
  PILOTAGE_SOCIAL_DISBURSEMENTS,
  PILOTAGE_SUPPLIER_INVOICES,
} from "@/finance/data/pilotageExcelSeed.generated";
import { defaultIntercoRelations } from "@/finance/lib/intercoDefaults";

export type DafSettings = {
  alertTresoThreshold: number;
  tvaStandardRate: number;
  tvaCreditReported: number;
  /** Début d’exercice comptable (YYYY-MM). */
  fiscalYearStart: string;
  /** Fin d’exercice comptable (YYYY-MM). */
  fiscalYearEnd: string;
  /** Seuil d’alerte BFR (€). 0 = désactivé. */
  alertBfrThreshold: number;
  /** Jour d’échéance TVA (15–24 typiquement). */
  tvaDueDay?: number;
};

export type ClientInvoiceOverride = {
  expectedDate?: string;
  note?: string | undefined;
  /** Force banque vs factor (prioritaire sur clients affacturés / Pennylane). */
  modeEncaissement?: "banque" | "factor";
  /**
   * Avance factor (~80 %) déjà reçue alors que Pennylane affiche encore le TTC entier.
   * Le dehors ne garde alors que la retenue (~20 %).
   */
  avanceFactorRecue?: boolean;
  /**
   * Date (YYYY-MM-DD) à laquelle la facture a été validée comme déposée chez le factor.
   * L'avance est alors prévue à J+affacturageDelaiJours (réglages, défaut 2).
   */
  depotFactorLe?: string | undefined;
  /**
   * Crédit banque Pennylane associé à l'avance factor (preuve du virement).
   * Renseigné quand on coche « Avance factor reçue » en choisissant un virement.
   */
  avanceFactorBankTxId?: string;
  /**
   * Masquée : hors recouvrement (KPIs / liste) et hors prévisionnel tréso.
   * Utile litige, doublon, créance abandonnée — sans toucher Pennylane.
   */
  exclu?: boolean;
};

/** Mode du prévisionnel social : auto (Excel si présent), taux, ou réel ERP 64x. */
export type SocialEngineMode = "auto" | "rates" | "erp";

export type ClientPaymentTerm = {
  id: string;
  clientName: string;
  paymentTermsLabel: string;
  delayDays: number;
  active: boolean;
};

export type RecurringPayment = {
  id: string;
  accountNumber: string;
  accountLabel: string;
  providerName: string;
  periodicity: "mensuel" | "trimestriel" | "annuel" | "ponctuel";
  amountHt: number;
  amountTva: number;
  amountTtc: number;
  annualBudget?: number;
  active: boolean;
  notes?: string;
};

export type PayrollAssumptions = {
  urssafRate: number;
  mutuelleRate: number;
  retraiteRate: number;
  cibtpRate: number;
};

export type PayrollLine = {
  id: string;
  fullName: string;
  category: string;
  sector: string;
  status: string;
  exitDate?: string;
  netMonthly: number;
  /** Colonnes Excel (« Juin F »…) ou mois YYYY-MM (Suivi). */
  monthly?: Record<string, number> | undefined;
  /** Charges sociales hors net par mois YYYY-MM (chargé Suivi − net). */
  chargesMonthly?: Record<string, number>;
  /** "suivi" = masse salariale RH de MESELEC Suivi, remplacée à chaque sync. */
  source?: "suivi";
  active: boolean;
};

export type SocialDisbursementLine = {
  label: string;
  monthly: Record<string, number>;
};

export type SocialDebtLine = {
  organism: string;
  amount: number;
};

export type ClientKpis = {
  aVenir: number;
  garantie: number;
  enRetard: number;
};

export type CcaForecast = {
  id: string;
  accountNumber: string;
  accountLabel: string;
  monthKey: string;
  kind: "apport" | "remboursement";
  amount: number;
};

export type ForecastOpexLine = {
  id: string;
  monthKey: string;
  accountNumber: string;
  accountLabel: string;
  amount: number;
  notes?: string;
};

export type CostKillingLever = {
  id: string;
  leverName: string;
  accountLabel: string;
  reductionPercent: number;
  expectedMonthlySaving: number;
  active: boolean;
  notes?: string;
};

export type PnlBudgetLine = {
  id: string;
  monthKey: string;
  accountNumber: string;
  accountLabel: string;
  category: string;
  plannedAmount: number;
};

/** Overrides Forecast locaux : lineId → monthKey → montant. */
export type PnlForecastOverrides = Record<string, Partial<Record<string, number>>>;

/**
 * Ligne P&L hors template (compte pas encore mappé).
 * Le forecast se saisit via `pnlForecastOverrides[id]` ; le réalisé suit le n° de compte si fourni.
 */
export type PnlCustomLine = {
  id: string;
  label: string;
  /** `produits` ou `charges` — position dans la grille + roll-up totaux. */
  section: "produits" | "charges";
  accountNumber?: string;
  category?: string;
};

export type TrialBalanceAccountRow = {
  number: string;
  formatted_number?: string;
  label: string;
  debits: string;
  credits: string;
  balance?: string;
};

export type TresoFrozenRef = {
  monthKey: string;
  amount: number;
};

export type ProjectedCaRow = {
  id: string;
  projectId: string;
  projectLabel: string;
  client: string;
  lieu: string | null;
  secteur: string | null;
  statutProjet: string;
  rowType: "cout" | "projete" | "realise";
  avancementMoPct: number | null;
  avancementCoutPct: number | null;
  coutCible: number | null;
  montantDevis: number | null;
  montantFacture: number | null;
  total: number;
  /**
   * Affaire factorisable (flag Suivi / ERP). null = non renseigné côté ERP.
   * Sert à préremplir `clientsAffactures` à la sync.
   */
  factorable?: boolean | null;
  /** Jours MO chiffrés au devis (`heures_estimees` Suivi). */
  joursBudget?: number | null;
  /** Jours MO déjà consommés (cumul). */
  joursConsommes?: number | null;
  /** Jours MO restants / planifiés ce mois. */
  joursMoCeMois?: number | null;
  /** Jours MO planifiés au mois suivant. */
  joursMoMoisSuivant?: number | null;
};

export type ProjectedCaSnapshot = {
  monthKey: string;
  refreshedAt: string | null;
  rows: ProjectedCaRow[];
};

export type ClientInvoice = {
  id: string;
  /** Id Pennylane brut (sans préfixe société en vue consolidée). */
  pennylaneId?: string;
  societeCode?: string;
  chantierCode?: string | undefined;
  chantier?: string | undefined;
  status?: "paye" | "paye_partiel" | "a_venir" | "en_retard" | "garantie" | string;
  statusLabel?: string;
  number?: string;
  client?: string;
  accountProduct?: string;
  product?: string;
  amountHt?: number;
  amountTtc?: number;
  amountTva?: number;
  remainingAmountTtc?: number;
  date?: string;
  dueDate?: string;
  /** Id modèle de facture Pennylane (`customer_invoice_template.id`). */
  invoiceTemplateId?: number;
  factored?: boolean | undefined;
  factorCollected?: number | undefined;
  factorFees?: number | undefined;
  garantie20?: number | undefined;
  paymentDateDirect?: string | undefined;
  paymentDateFactor80?: string | undefined;
  paymentDateGarantieRelease?: string | undefined;
  contact?: string;
  relanceDate?: string;
  paymentConfirmed?: string;
  comment?: string;
  /** URL PDF Pennylane (expire ~30 min après génération). */
  publicFileUrl?: string;
  filename?: string;
  /** Archivée dans Pennylane : hors prévisionnel. */
  archived?: boolean;
};

/** Demande d'achat Suivi sans facture liée (statuts validés ou en attente de validation). */
export type DemandeAchat = {
  id: string;
  statut: string;
  dateDemande: string;
  dateLivraison?: string | undefined;
  dateBdc?: string | undefined;
  numeroBdc?: string | undefined;
  montantTtc: number;
  montantHt: number;
  libelle?: string | undefined;
  categorie?: string | undefined;
  fournisseur?: string | undefined;
  pennylaneSupplierId?: string | undefined;
  chantier?: string | undefined;
};

export type SupplierInvoice = {
  id: string;
  pennylaneId?: string;
  societeCode?: string;
  number?: string;
  supplier?: string;
  supplierId?: string;
  /** Archivée dans Pennylane (doublon, facture remplacée…) : hors prévisionnel. */
  archived?: boolean;
  /** Avoir : montants stockés en négatif. */
  creditNote?: boolean;
  /** payment_status Pennylane brut (to_be_paid, fully_paid…). */
  paymentStatus?: string;
  updatedAt?: string;
  accountNumber?: string;
  accountLabel?: string;
  amountTtc?: number;
  amountHt?: number;
  amountTva?: number;
  remainingAmountTtc?: number;
  date?: string;
  dueDate?: string;
  status?: string;
  statusLabel?: string;
  publicFileUrl?: string;
  filename?: string;
  label?: string;
};

export type BankTransaction = {
  id: string;
  date: string;
  label?: string;
  amount: number;
  currency?: string;
  bankAccountId?: string;
};

export type DashboardSnapshot = {
  months: string[];
  focusMonth: string;
  periodLabel: string;
  kpis: {
    ca6m: number;
    charges6m: number;
    masseSalariale6m: number;
    masseSalarialePctCa: number;
    tresorerie: number;
    tresorerieDateLabel: string;
    fluxNet6m: number;
  };
  tresoEvolution: Array<{
    monthKey: string;
    monthLabel: string;
    encaissements: number;
    decaissements: number;
    fluxNet: number;
    tresorerie: number;
  }>;
  juinReel: Array<{ indicateur: string; reel: number }>;
  juinBudget: Record<string, number | null>;
  sorties: Array<{ id: string; label: string; amount: number; pct: number }>;
  totalSorties: number;
};

export type DafStore = {
  settings: DafSettings;
  clientTerms: ClientPaymentTerm[];
  recurringPayments: RecurringPayment[];
  payrollAssumptions: PayrollAssumptions;
  payrollLines: PayrollLine[];
  ccaForecast: CcaForecast[];
  forecastOpex: ForecastOpexLine[];
  costKillingLevers: CostKillingLever[];
  /** Legacy TCD seed — le P&L complet vient du template + overrides. */
  pnlBudgetLines: PnlBudgetLine[];
  pnlForecastOverrides: PnlForecastOverrides;
  /** Lignes budget ajoutées hors mapping template. */
  pnlCustomLines: PnlCustomLine[];
  tresoFrozenRef: TresoFrozenRef[];
  tresoOpeningBalance: number;
  /** true = solde d’ouverture = bankBalance Pennylane ; false = saisie manuelle. */
  tresoOpeningUsePennylane: boolean;
  clientKpis: ClientKpis;
  clientInvoices: ClientInvoice[];
  supplierInvoices: SupplierInvoice[];
  socialDisbursements: SocialDisbursementLine[];
  socialDebt: SocialDebtLine[];
  socialDebtDateLabel: string;
  bankBalance: number;
  bankRefreshedAt?: string;
  /** Mouvements bancaires Pennylane (encaissements / décaissements). */
  bankTransactions: BankTransaction[];
  /** Dernier snapshot réel du pilotage CA produit dans MESELEC Suivi. */
  projectedCaSnapshot: ProjectedCaSnapshot | null;
  trialBalanceByMonth: Record<string, { produits: number; charges: number }>;
  trialBalanceRowsByMonth: Record<string, TrialBalanceAccountRow[]>;
  /** Snapshot tableau de bord (janv.–juin 2026, source Excel). */
  dashboardSnapshot: DashboardSnapshot;
  /** Historique BFR (un point / mois, alimenté à la sync). */
  bfrHistory: Array<{
    monthKey: string;
    creances: number;
    dettes: number;
    bfr: number;
    recordedAt: string;
  }>;
  /** Relations inter-sociétés pour élimination en consolidation. */
  intercoRelations: Array<{
    id: string;
    fromCode: string;
    toCode: string;
    label: string;
    matchNames: string[];
  }>;
  /** Rempli uniquement en vue consolidée. */
  intercoEliminationSummary?: {
    eliminatedCa: number;
    eliminatedCharges: number;
    clientCount: number;
    supplierCount: number;
  };
  /** Dernière sync (légère ou complète). */
  lastSyncAt?: string;
  /** Dernière sync complète (fournisseurs + balance). */
  lastFullSyncAt?: string | undefined;
  /** Dernière récupération des factures fournisseurs (complète ou récentes / ouvertes). */
  supplierSyncedAt?: string | undefined;
  /** Dernière récupération de la masse salariale Suivi (payrollLines source "suivi"). */
  payrollSuiviSyncedAt?: string | undefined;
  /** Demandes d'achat Suivi, remplacées à chaque sync. */
  demandesAchat?: DemandeAchat[] | undefined;
  /** Overrides terrain sur encaissement prévu (Pennylane reste read-only). */
  clientInvoiceOverrides?: Record<string, ClientInvoiceOverride>;
  /** Patterns de dépenses confirmés / ignorés (ids patternDetection). */
  confirmedPatternIds?: string[];
  ignoredPatternIds?: string[];
  /** Source du prévisionnel social. */
  socialEngineMode?: SocialEngineMode;
};

export const defaultStore = (): DafStore => defaultStoreForCode("MESELEC");

/** Données par société — seul MESELEC a l'import Excel Pilotage pour l'instant. */
export function defaultStoreForCode(code: string): DafStore {
  if (code === "MESELEC") return meselecPilotageStore();
  return emptyStoreForCode(code);
}

function meselecPilotageStore(): DafStore {
  return {
    settings: {
      alertTresoThreshold: 20000,
      tvaStandardRate: 0.2,
      tvaCreditReported: 8269,
      fiscalYearStart: "2026-01",
      fiscalYearEnd: "2026-12",
      alertBfrThreshold: 150000,
      tvaDueDay: 24,
    },
    clientInvoiceOverrides: {},
    confirmedPatternIds: [],
    ignoredPatternIds: [],
    socialEngineMode: "auto",
    clientTerms: [
      {
        id: "1",
        clientName: "EIFFAGE ENERGIE SYSTEMES IDF",
        paymentTermsLabel: "45 FDM",
        delayDays: 45,
        active: true,
      },
      {
        id: "2",
        clientName: "DALKIA CITELUM",
        paymentTermsLabel: "45 FDM",
        delayDays: 45,
        active: true,
      },
      {
        id: "3",
        clientName: "ATELIER ORWEL",
        paymentTermsLabel: "30 FDM",
        delayDays: 30,
        active: true,
      },
    ],
    recurringPayments: PILOTAGE_RECURRING_PAYMENTS,
    payrollAssumptions: PILOTAGE_PAYROLL_ASSUMPTIONS,
    payrollLines: PILOTAGE_PAYROLL_LINES,
    ccaForecast: PILOTAGE_CCA_FORECAST,
    forecastOpex: [
      {
        id: "1",
        monthKey: currentMonthPlus(0),
        accountNumber: "601000000",
        accountLabel: "Achats matières",
        amount: 9600,
      },
      {
        id: "2",
        monthKey: currentMonthPlus(0),
        accountNumber: "604010000",
        accountLabel: "Prestations CISSE LAGANE 1",
        amount: 3990,
      },
      {
        id: "3",
        monthKey: currentMonthPlus(1),
        accountNumber: "601000000",
        accountLabel: "Achats matières",
        amount: 10000,
      },
    ],
    costKillingLevers: [
      {
        id: "1",
        leverName: "Cadeaux clientèle",
        accountLabel: "Cl.62",
        reductionPercent: 1,
        expectedMonthlySaving: 800,
        active: true,
      },
      {
        id: "2",
        leverName: "Réceptions",
        accountLabel: "Cl.62",
        reductionPercent: 0.5,
        expectedMonthlySaving: 1200,
        active: true,
      },
      {
        id: "3",
        leverName: "Locations matériel",
        accountLabel: "Cl.61",
        reductionPercent: 0.2,
        expectedMonthlySaving: 1500,
        active: false,
      },
    ],
    pnlBudgetLines: [],
    pnlForecastOverrides: {},
    pnlCustomLines: [],
    tresoFrozenRef: [
      { monthKey: currentMonthPlus(0), amount: 4270 },
      { monthKey: currentMonthPlus(1), amount: -10050 },
      { monthKey: currentMonthPlus(2), amount: -2068 },
      { monthKey: currentMonthPlus(3), amount: -64603 },
    ],
    tresoOpeningBalance: DASHBOARD_TRESO_OPENING_BEFORE_JAN,
    tresoOpeningUsePennylane: true,
    clientKpis: PILOTAGE_CLIENT_KPIS,
    clientInvoices: PILOTAGE_CLIENT_INVOICES,
    supplierInvoices: PILOTAGE_SUPPLIER_INVOICES,
    socialDisbursements: PILOTAGE_SOCIAL_DISBURSEMENTS,
    socialDebt: PILOTAGE_SOCIAL_DEBT,
    socialDebtDateLabel: PILOTAGE_SOCIAL_DEBT_DATE_LABEL,
    bankBalance: 736,
    bankRefreshedAt: new Date().toISOString(),
    bankTransactions: [],
    projectedCaSnapshot: null,
    dashboardSnapshot: createDefaultDashboardSnapshot(),
    bfrHistory: [],
    intercoRelations: defaultIntercoRelations(),
    ...seedTrialBalanceBundle(),
  };
}

function emptyStoreForCode(code: string): DafStore {
  return {
    settings: {
      alertTresoThreshold: 20000,
      tvaStandardRate: 0.2,
      tvaCreditReported: 0,
      fiscalYearStart: "2026-01",
      fiscalYearEnd: "2026-12",
      alertBfrThreshold: 150000,
      tvaDueDay: 24,
    },
    clientTerms: [],
    recurringPayments: [],
    payrollAssumptions: {
      urssafRate: 0.23,
      mutuelleRate: 0.037,
      retraiteRate: 0.017,
      cibtpRate: 0.197,
    },
    payrollLines: [],
    ccaForecast: [],
    forecastOpex: [],
    costKillingLevers: [],
    pnlBudgetLines: [],
    pnlForecastOverrides: {},
    pnlCustomLines: [],
    tresoFrozenRef: [],
    tresoOpeningBalance: 0,
    tresoOpeningUsePennylane: true,
    clientKpis: { aVenir: 0, garantie: 0, enRetard: 0 },
    clientInvoices: [],
    supplierInvoices: [],
    socialDisbursements: [],
    socialDebt: [],
    socialDebtDateLabel: "",
    bankBalance: 0,
    bankTransactions: [],
    projectedCaSnapshot: null,
    dashboardSnapshot: createEmptyDashboardSnapshot(code),
    trialBalanceRowsByMonth: {},
    trialBalanceByMonth: {},
    bfrHistory: [],
    intercoRelations: defaultIntercoRelations(),
    clientInvoiceOverrides: {},
    confirmedPatternIds: [],
    ignoredPatternIds: [],
    socialEngineMode: "auto",
  };
}

function currentMonthPlus(delta: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function seedTrialBalanceBundle(): Pick<
  DafStore,
  "trialBalanceRowsByMonth" | "trialBalanceByMonth"
> {
  const trialBalanceRowsByMonth = seedTrialBalanceRowsByMonth();
  return {
    trialBalanceRowsByMonth,
    trialBalanceByMonth: aggregateTbTotals(trialBalanceRowsByMonth),
  };
}
