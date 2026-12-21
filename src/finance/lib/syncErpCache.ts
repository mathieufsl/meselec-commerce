import { fetchPennylaneBridge } from "@/finance/lib/erpBridge";
import { upsertBfrHistory } from "@/finance/lib/bfrCalculation";
import { getDafStoreForCode, setDafStoreForCode } from "@/finance/lib/dafStore";
import type {
  ClientInvoice,
  DemandeAchat,
  PayrollLine,
  SupplierInvoice,
} from "@/finance/lib/dafTypes";
import {
  mapSuiviPayrollLines,
  mergeSuiviPayrollLines,
  type SuiviMasseSalariale,
} from "@/finance/lib/suiviPayroll";
import {
  fusionnerDemandesAchat,
  mapSuiviDemandesAchat,
  type SuiviDemandesAchat,
} from "@/finance/lib/treso/demandesAchat";
import {
  buildPennylaneHydrationPatch,
  mapPennylaneSupplierInvoices,
} from "@/finance/lib/pennylaneMap";
import { mergeSupplierInvoices } from "@/finance/lib/supplierInvoiceState";
import { mapProjectedCaSnapshot } from "@/finance/lib/projectedCa";
import { getSocietes } from "@/finance/lib/societes";
import { getTresoEntite, saveReglages } from "@/finance/lib/treso/tresoStore";
import { supabase } from "@/integrations/supabase/client";

/** Clés de lookup facture client (id préfixé société ou pennylaneId brut). */
function clientInvoiceLookupKeys(inv: ClientInvoice, societeCode?: string): string[] {
  const keys = new Set<string>();
  if (inv.id) keys.add(inv.id);
  if (inv.pennylaneId) keys.add(inv.pennylaneId);
  const code = societeCode || inv.societeCode;
  if (code && inv.pennylaneId) keys.add(`${code}:${inv.pennylaneId}`);
  if (code && inv.id && !inv.id.includes(":")) keys.add(`${code}:${inv.id}`);
  if (inv.id.includes(":")) keys.add(inv.id.split(":").pop()!);
  return [...keys];
}

/**
 * Pennylane n'expose pas le flag factor : on conserve factored / factorCollected
 * (seed Excel, saisie UI) lors du replace sync.
 */
export function mergeClientInvoicesPreservingFactor(
  previous: ClientInvoice[],
  incoming: ClientInvoice[],
  societeCode?: string,
): { invoices: ClientInvoice[]; factorClientNames: string[] } {
  const prevByKey = new Map<string, ClientInvoice>();
  for (const inv of previous) {
    for (const k of clientInvoiceLookupKeys(inv, societeCode)) {
      if (!prevByKey.has(k)) prevByKey.set(k, inv);
    }
  }
  const factorNames = new Set<string>();
  const invoices = incoming.map((inv) => {
    let previousMatch: ClientInvoice | undefined;
    for (const k of clientInvoiceLookupKeys(inv, societeCode)) {
      previousMatch = prevByKey.get(k);
      if (previousMatch) break;
    }
    if (!previousMatch) {
      if (inv.factored && inv.client?.trim()) factorNames.add(inv.client.trim());
      return inv;
    }
    const factored = previousMatch.factored === true ? true : inv.factored;
    const merged: ClientInvoice = {
      ...inv,
      // Chantier lié manuellement / seed Excel.
      chantierCode: previousMatch.chantierCode ?? inv.chantierCode,
      chantier: previousMatch.chantier ?? inv.chantier,
      factored,
      factorCollected:
        previousMatch.factorCollected != null && Number.isFinite(previousMatch.factorCollected)
          ? previousMatch.factorCollected
          : inv.factorCollected,
      factorFees:
        previousMatch.factorFees != null && Number.isFinite(previousMatch.factorFees)
          ? previousMatch.factorFees
          : inv.factorFees,
      garantie20:
        previousMatch.garantie20 != null && Number.isFinite(previousMatch.garantie20)
          ? previousMatch.garantie20
          : inv.garantie20,
      paymentDateFactor80: previousMatch.paymentDateFactor80 ?? inv.paymentDateFactor80,
      paymentDateGarantieRelease:
        previousMatch.paymentDateGarantieRelease ?? inv.paymentDateGarantieRelease,
      paymentDateDirect: previousMatch.paymentDateDirect ?? inv.paymentDateDirect,
    };
    if (merged.factored && merged.client?.trim()) factorNames.add(merged.client.trim());
    return merged;
  });
  return { invoices, factorClientNames: [...factorNames] };
}

type UntypedTable = {
  upsert: (v: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
  insert: (v: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
};
const db = supabase as unknown as { from: (table: string) => UntypedTable };
type SelectableDb = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        value: string,
      ) => {
        maybeSingle: () => Promise<{
          data: { id?: string } | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
};

/**
 * light = quotidien (banque + clients + fournisseurs récents / ouvertes + CA) ;
 * full = toutes les factures fournisseurs + balance.
 */
export type SyncMode = "light" | "full";

export type SyncProgressStepId =
  | "bank-summary"
  | "bank-transactions"
  | "client-invoices"
  | "supplier-invoices"
  | "ca-projete"
  | "trial-balance"
  | "masse-salariale"
  | "demandes-achat"
  | "persist";

export type SyncProgressEvent =
  | { kind: "societe"; societeCode: string; mode: SyncMode }
  | {
      kind: "step";
      societeCode: string;
      step: SyncProgressStepId;
      status: "running" | "done" | "error" | "skipped";
      detail?: string;
    };

/** Sources qu'une sync sur mesure peut choisir ; une source non choisie garde son cache. */
export type SyncSource =
  "banque" | "clients" | "fournisseurs" | "chantiers" | "balance" | "salaires" | "demandes-achat";

export const SYNC_SOURCES: Array<{ id: SyncSource; label: string; steps: SyncProgressStepId[] }> = [
  { id: "banque", label: "Banque", steps: ["bank-summary", "bank-transactions"] },
  { id: "clients", label: "Factures clients", steps: ["client-invoices"] },
  { id: "fournisseurs", label: "Factures fournisseurs", steps: ["supplier-invoices"] },
  { id: "chantiers", label: "Pilotage chantiers", steps: ["ca-projete"] },
  { id: "balance", label: "Balance des comptes", steps: ["trial-balance"] },
  { id: "salaires", label: "Masse salariale Suivi", steps: ["masse-salariale"] },
  { id: "demandes-achat", label: "Demandes d'achat Suivi", steps: ["demandes-achat"] },
];

export type SyncProgressOptions = {
  onProgress?: (event: SyncProgressEvent) => void;
  mode?: SyncMode;
  /** Absent : toutes les sources du mode. La balance n'est lue en légère que si elle est choisie. */
  sources?: SyncSource[] | undefined;
};

async function assertNoError(p: Promise<{ error: { message: string } | null }>) {
  const res = await p;
  if (res.error) throw new Error(res.error.message);
}

/**
 * Les sociétés ajoutées depuis Réglages n'existent que dans le registre local :
 * on crée la ligne daf_societes (même id) avant d'écrire les caches erp_cache_*,
 * sinon la FK societe_id rejette l'upsert.
 * Si le code existe déjà en base sous un autre id (société recréée, autre poste),
 * on renvoie l'id de la base pour les écritures.
 */
async function ensureSocieteRow(societeCode: string, societeId: string): Promise<string> {
  const existing = await (supabase as unknown as SelectableDb)
    .from("daf_societes")
    .select("id")
    .eq("code", societeCode)
    .maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  const existingId = existing.data?.id;
  if (existingId) return existingId;

  const societe = getSocietes().find((s) => s.id === societeId);
  if (!societe) return societeId;
  await assertNoError(
    db.from("daf_societes").insert({
      id: societe.id,
      code: societe.code,
      nom: societe.nom,
      groupe: societe.groupe,
      siren: societe.siren ?? null,
      pennylane_key_env: societe.pennylaneKeyEnv,
      actif: societe.actif,
    }),
  );
  return societe.id;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Cause lisible d'un échec Suivi, sans recopier le message (il peut contenir un secret). */
function raisonSuivi(err: unknown): string {
  const msg = (err as Error)?.message ?? "";
  if (/Invalid URL/i.test(msg)) return "Adresse Suivi invalide (SUIVI_SUPABASE_URL)";
  if (/manquant/i.test(msg)) return "Secrets Suivi manquants";
  if (/Clé bridge invalide|401/i.test(msg)) return "Clé bridge refusée par Suivi";
  return "Suivi indisponible";
}

function report(onProgress: SyncProgressOptions["onProgress"], event: SyncProgressEvent) {
  onProgress?.(event);
}

export const LIGHT_SYNC_STEPS: Array<{ id: SyncProgressStepId; label: string }> = [
  { id: "bank-summary", label: "Solde bancaire" },
  { id: "bank-transactions", label: "Transactions bancaires" },
  { id: "client-invoices", label: "Factures clients" },
  { id: "supplier-invoices", label: "Factures fournisseurs (récentes / ouvertes)" },
  { id: "ca-projete", label: "Pilotage chantiers" },
  { id: "masse-salariale", label: "Masse salariale Suivi" },
  { id: "demandes-achat", label: "Demandes d'achat Suivi" },
  { id: "persist", label: "Mise à jour du store" },
];

export const FULL_SYNC_STEPS: Array<{ id: SyncProgressStepId; label: string }> = [
  { id: "bank-summary", label: "Solde bancaire" },
  { id: "bank-transactions", label: "Transactions bancaires" },
  { id: "client-invoices", label: "Factures clients" },
  { id: "supplier-invoices", label: "Factures fournisseurs" },
  { id: "ca-projete", label: "Pilotage chantiers" },
  { id: "trial-balance", label: "Balance des comptes" },
  { id: "masse-salariale", label: "Masse salariale Suivi" },
  { id: "demandes-achat", label: "Demandes d'achat Suivi" },
  { id: "persist", label: "Mise à jour du store" },
];

/** Étapes affichées pour une sync : celles des sources choisies, puis la mise à jour du store. */
export function syncStepsFor(
  mode: SyncMode,
  sources?: SyncSource[],
): Array<{ id: SyncProgressStepId; label: string }> {
  const base =
    mode === "light" && !sources?.includes("balance") ? LIGHT_SYNC_STEPS : FULL_SYNC_STEPS;
  if (!sources) return base;
  const ids = new Set(SYNC_SOURCES.filter((s) => sources.includes(s.id)).flatMap((s) => s.steps));
  return base.filter((s) => s.id === "persist" || ids.has(s.id));
}

/**
 * Sync Pennylane — séquentiel pour éviter les 429.
 * mode light : banque + clients + fournisseurs récents / ouverts + CA (quotidien)
 * mode full : + toutes les factures fournisseurs + balance P&L
 */
export async function syncErpCacheForSociete(
  societeCode: string,
  societeId: string,
  options?: SyncProgressOptions,
) {
  const mode: SyncMode = options?.mode ?? "full";
  const onProgress = options?.onProgress;
  const pause = mode === "light" ? 150 : 400;
  report(onProgress, { kind: "societe", societeCode, mode });

  const now = new Date().toISOString();
  const year = String(new Date().getFullYear());
  const bridgeOpts = { societe: societeCode };
  const prev = getDafStoreForCode(societeCode);
  const sources = options?.sources;
  const want = (s: SyncSource) => !sources || sources.includes(s);
  const nonDemandee = (step: SyncProgressStepId) =>
    report(onProgress, {
      kind: "step",
      societeCode,
      step,
      status: "skipped",
      detail: "Non demandée",
    });

  let bankSummary: unknown = null;
  let bankTransactions: unknown = { items: [] };
  if (want("banque")) {
    report(onProgress, { kind: "step", societeCode, step: "bank-summary", status: "running" });
    bankSummary = await fetchPennylaneBridge<{ items?: unknown[]; refreshed_at?: string }>(
      "bank-summary",
      undefined,
      bridgeOpts,
    );
    report(onProgress, { kind: "step", societeCode, step: "bank-summary", status: "done" });
    await sleep(pause);

    report(onProgress, { kind: "step", societeCode, step: "bank-transactions", status: "running" });
    let bankTxSkipped = false;
    try {
      bankTransactions = await fetchPennylaneBridge<{ items?: unknown[]; refreshed_at?: string }>(
        "bank-transactions",
        { year, max_pages: mode === "light" ? 10 : 40 },
        bridgeOpts,
      );
    } catch (err) {
      bankTxSkipped = true;
      console.warn("[pennylane-sync] bank-transactions:", (err as Error).message);
    }
    const bankTxCount = Array.isArray(bankTransactions)
      ? bankTransactions.length
      : ((bankTransactions as { items?: unknown[] })?.items ?? []).length;
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "bank-transactions",
      status: bankTxSkipped ? "skipped" : "done",
      detail: bankTxSkipped
        ? "Scope indisponible — ignoré"
        : `${bankTxCount} transactions${mode === "light" ? " (récentes)" : ""}`,
    });
    await sleep(pause);
  } else {
    nonDemandee("bank-summary");
    nonDemandee("bank-transactions");
  }

  let clientInvoices: {
    invoices?: unknown[];
    customers_by_id?: Record<string, unknown>;
    refreshed_at?: string;
  } | null = null;
  if (want("clients")) {
    report(onProgress, { kind: "step", societeCode, step: "client-invoices", status: "running" });
    clientInvoices = await fetchPennylaneBridge<{
      invoices?: unknown[];
      customers_by_id?: Record<string, unknown>;
      refreshed_at?: string;
    }>("client-invoices", { max_pages: mode === "light" ? 12 : 20 }, bridgeOpts);
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "client-invoices",
      status: "done",
      detail: `${(clientInvoices?.invoices ?? []).length} factures`,
    });
    await sleep(pause);
  } else {
    nonDemandee("client-invoices");
  }

  let suppliers: SupplierFetch | null = null;
  if (want("fournisseurs")) {
    try {
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "supplier-invoices",
        status: "running",
      });
      suppliers = await fetchSupplierInvoices(mode, bridgeOpts, pause);
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "supplier-invoices",
        status: "done",
        detail:
          mode === "full"
            ? `${suppliers.invoices.length} factures`
            : `${suppliers.invoices.length} récentes / ouvertes`,
      });
    } catch (err) {
      // Sync complète : bloquant (comportement historique). Sync légère : on garde le cache.
      if (mode === "full") throw err;
      console.warn("[pennylane-sync] supplier-invoices:", (err as Error).message);
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "supplier-invoices",
        status: "skipped",
        detail: "Indisponible — cache conservé",
      });
    }
    await sleep(pause);
  } else {
    nonDemandee("supplier-invoices");
  }

  let projectedCaSnapshot: ReturnType<typeof mapProjectedCaSnapshot> = null;
  if (want("chantiers")) {
    report(onProgress, { kind: "step", societeCode, step: "ca-projete", status: "running" });
    let projectedCaPayload: unknown = [];
    let projectedCaSkipped = false;
    try {
      projectedCaPayload = await fetchPennylaneBridge<unknown[]>(
        "ca-projete",
        undefined,
        bridgeOpts,
      );
    } catch (err) {
      projectedCaSkipped = true;
      console.warn("[pilotage-sync] ca-projete:", (err as Error).message);
    }
    projectedCaSnapshot = mapProjectedCaSnapshot(projectedCaPayload);
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "ca-projete",
      status: projectedCaSkipped ? "skipped" : "done",
      detail: projectedCaSnapshot
        ? `${projectedCaSnapshot.rows.length} lignes · ${projectedCaSnapshot.monthKey}`
        : "Aucun snapshot",
    });
    await sleep(mode === "light" ? 100 : 250);
  } else {
    nonDemandee("ca-projete");
  }

  // Balance : toujours en complète (sauf décochée), en légère seulement si choisie.
  const avecBalance = sources ? sources.includes("balance") : mode === "full";
  let trialBalance:
    | { month_key: string; rows: unknown[]; error?: string | null; refreshed_at?: string }[]
    | undefined;
  if (avecBalance) {
    report(onProgress, { kind: "step", societeCode, step: "trial-balance", status: "running" });
    trialBalance = await fetchPennylaneBridge<
      { month_key: string; rows: unknown[]; error?: string | null; refreshed_at?: string }[]
    >("trial-balance", undefined, bridgeOpts);
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "trial-balance",
      status: "done",
      detail: `${(trialBalance ?? []).length} mois`,
    });
  } else {
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "trial-balance",
      status: "skipped",
      detail: sources ? "Non demandée" : "Conservée (sync légère)",
    });
  }

  let suiviPayroll: PayrollLine[] | null = null;
  if (!want("salaires")) {
    nonDemandee("masse-salariale");
  } else if (societeCode === "MESELEC") {
    report(onProgress, { kind: "step", societeCode, step: "masse-salariale", status: "running" });
    try {
      // Depuis M-1 : la tréso émet les cotisations de M-1 dans le mois courant.
      const today = new Date();
      const prevMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const from = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, "0")}`;
      const payload = await fetchPennylaneBridge<SuiviMasseSalariale>(
        "masse-salariale",
        { from, months: 24 },
        bridgeOpts,
      );
      const lines = mapSuiviPayrollLines(payload);
      suiviPayroll = lines.length ? lines : null;
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "masse-salariale",
        status: suiviPayroll ? "done" : "skipped",
        detail: suiviPayroll ? `${lines.length} salariés` : "Aucun salaire saisi dans Suivi",
      });
    } catch (err) {
      console.warn("[suivi-sync] masse-salariale:", (err as Error).message);
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "masse-salariale",
        status: "skipped",
        detail: `${raisonSuivi(err)} — salariés conservés`,
      });
    }
  } else {
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "masse-salariale",
      status: "skipped",
      detail: "MESELEC uniquement",
    });
  }

  let demandesAchat: DemandeAchat[] | null = null;
  if (!want("demandes-achat")) {
    nonDemandee("demandes-achat");
  } else if (societeCode === "MESELEC") {
    report(onProgress, { kind: "step", societeCode, step: "demandes-achat", status: "running" });
    try {
      const payload = await fetchPennylaneBridge<SuiviDemandesAchat>(
        "demandes-achat",
        {},
        bridgeOpts,
      );
      const fusion = fusionnerDemandesAchat(prev.demandesAchat, mapSuiviDemandesAchat(payload));
      demandesAchat = fusion.demandes;
      const changements = [
        fusion.ajoutees ? `${fusion.ajoutees} nouvelle${fusion.ajoutees > 1 ? "s" : ""}` : "",
        fusion.modifiees ? `${fusion.modifiees} modifiée${fusion.modifiees > 1 ? "s" : ""}` : "",
        fusion.retirees
          ? `${fusion.retirees} sortie${fusion.retirees > 1 ? "s" : ""} de l'ERP`
          : "",
      ].filter(Boolean);
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "demandes-achat",
        status: "done",
        detail: `${demandesAchat.length} demandes · ${changements.join(", ") || "aucun changement"}`,
      });
    } catch (err) {
      console.warn("[suivi-sync] demandes-achat:", (err as Error).message);
      report(onProgress, {
        kind: "step",
        societeCode,
        step: "demandes-achat",
        status: "skipped",
        detail: `${raisonSuivi(err)} — demandes conservées`,
      });
    }
  } else {
    report(onProgress, {
      kind: "step",
      societeCode,
      step: "demandes-achat",
      status: "skipped",
      detail: "MESELEC uniquement",
    });
  }

  report(onProgress, { kind: "step", societeCode, step: "persist", status: "running" });

  societeId = await ensureSocieteRow(societeCode, societeId);

  if (clientInvoices) {
    await assertNoError(
      db.from("erp_cache_client_invoices").upsert({
        societe_id: societeId,
        invoices: clientInvoices.invoices ?? [],
        customers_by_id: clientInvoices.customers_by_id ?? {},
        refreshed_at: clientInvoices.refreshed_at ?? now,
      }),
    );
  }

  if (mode === "full" && suppliers) {
    await assertNoError(
      db.from("erp_cache_supplier_invoices").upsert({
        societe_id: societeId,
        invoices: suppliers.raw,
        refreshed_at: suppliers.refreshedAt ?? now,
      }),
    );
  }

  if (bankSummary) {
    await assertNoError(
      db.from("erp_cache_bank_summary").upsert({
        societe_id: societeId,
        payload: {
          ...(typeof bankSummary === "object" ? bankSummary : {}),
          transactions: Array.isArray(bankTransactions)
            ? bankTransactions
            : ((bankTransactions as { items?: unknown[] })?.items ?? []),
        },
        refreshed_at: (bankSummary as { refreshed_at?: string })?.refreshed_at ?? now,
      }),
    );
  }
  if (projectedCaSnapshot) {
    await assertNoError(
      db.from("erp_cache_ca_projete").upsert({
        societe_id: societeId,
        rows: projectedCaSnapshot.rows,
        refreshed_at: projectedCaSnapshot.refreshedAt ?? now,
      }),
    );
  }
  if (trialBalance) {
    for (const row of trialBalance) {
      await assertNoError(
        db.from("erp_cache_trial_balance_months").upsert({
          societe_id: societeId,
          month_key: row.month_key,
          rows: row.rows ?? [],
          error: row.error ?? null,
          refreshed_at: row.refreshed_at ?? now,
        }),
      );
    }
  }

  const patch = buildPennylaneHydrationPatch({
    bankSummary,
    bankTransactions,
    clientInvoices,
    supplierInvoices: { items: [] }, // fusion dédiée ci-dessous (mergeSupplierInvoices)
    trialBalance: trialBalance ?? [],
    syncedAt: now,
  });
  // Une sync qui n'a pas relu banque et clients ne compte pas comme la sync du jour.
  const banqueEtClients = Boolean(bankSummary && clientInvoices);

  let nextSuppliers: SupplierInvoice[] = prev.supplierInvoices;
  let nextClientsFinal = prev.clientInvoices;
  let factorClientNames: string[] = [];
  setDafStoreForCode(societeCode, (s) => {
    const mappedIncoming = clientInvoices
      ? patch.clientInvoices.map((inv) => ({
          ...inv,
          societeCode,
          pennylaneId: inv.pennylaneId ?? inv.id,
        }))
      : null;
    const mergedClients = mappedIncoming
      ? mergeClientInvoicesPreservingFactor(s.clientInvoices, mappedIncoming, societeCode)
      : null;
    const nextClients = mergedClients?.invoices ?? s.clientInvoices;
    if (mergedClients) factorClientNames = mergedClients.factorClientNames;
    nextClientsFinal = nextClients;
    nextSuppliers = suppliers
      ? mergeSupplierInvoices(
          s.supplierInvoices,
          suppliers.invoices.map((inv) => ({
            ...inv,
            societeCode,
            pennylaneId: inv.pennylaneId ?? inv.id,
          })),
          { replace: mode === "full", openIds: suppliers.openIds },
        )
      : s.supplierInvoices;
    const paidIds = new Set(
      nextClients
        .filter((inv) => {
          const st = (inv.status || "").toLowerCase();
          return st === "paye" || st === "paid" || st === "cancelled" || st === "annule";
        })
        .map((inv) => inv.id),
    );
    const nextOverrides = { ...(s.clientInvoiceOverrides ?? {}) };
    for (const id of Object.keys(nextOverrides)) {
      if (paidIds.has(id) || !nextClients.some((c) => c.id === id)) {
        delete nextOverrides[id];
      }
    }
    return {
      ...s,
      ...(bankSummary
        ? {
            bankBalance: patch.bankBalance,
            bankRefreshedAt: patch.bankRefreshedAt,
            bankTransactions: patch.bankTransactions,
          }
        : {}),
      clientInvoices: nextClients,
      clientKpis: clientInvoices ? patch.clientKpis : s.clientKpis,
      supplierInvoices: nextSuppliers,
      projectedCaSnapshot: projectedCaSnapshot ?? s.projectedCaSnapshot,
      trialBalanceRowsByMonth: trialBalance
        ? patch.trialBalanceRowsByMonth
        : s.trialBalanceRowsByMonth,
      trialBalanceByMonth: trialBalance ? patch.trialBalanceByMonth : s.trialBalanceByMonth,
      ...(banqueEtClients ? { lastSyncAt: patch.lastSyncAt } : {}),
      ...(mode === "full" && !sources ? { lastFullSyncAt: patch.lastSyncAt } : {}),
      supplierSyncedAt: suppliers ? now : s.supplierSyncedAt,
      payrollLines: suiviPayroll
        ? mergeSuiviPayrollLines(s.payrollLines, suiviPayroll)
        : s.payrollLines,
      payrollSuiviSyncedAt: suiviPayroll ? now : s.payrollSuiviSyncedAt,
      demandesAchat: demandesAchat ?? s.demandesAchat,
      clientInvoiceOverrides: nextOverrides,
      bfrHistory: upsertBfrHistory({
        ...s,
        clientInvoices: nextClients,
        supplierInvoices: nextSuppliers,
      }),
    };
  });

  // Enrichir « clients affacturés » depuis les flags factor conservés (seed Excel / UI)
  // + flag `factorable` du CA projeté Suivi (quand le bridge le fournit).
  {
    const fromCa = new Map<string, boolean>();
    if (projectedCaSnapshot) {
      for (const row of projectedCaSnapshot.rows) {
        const name = row.client?.trim();
        if (!name || row.factorable == null) continue;
        // Une affaire factorable suffit à marquer le client ; une affaire false
        // n'écrase pas un true déjà vu dans le même snapshot.
        if (row.factorable === true || !fromCa.has(name)) fromCa.set(name, row.factorable);
      }
    }
    if (factorClientNames.length > 0 || fromCa.size > 0) {
      try {
        const prev = getTresoEntite(societeCode).reglages.clientsAffactures ?? {};
        const next: Record<string, boolean> = { ...prev };
        let changed = false;
        for (const name of factorClientNames) {
          if (next[name] === true) continue;
          // Ne pas écraser un forçage explicite « banque ».
          if (next[name] === false) continue;
          next[name] = true;
          changed = true;
        }
        for (const [name, factorable] of fromCa) {
          if (next[name] === factorable) continue;
          // Forçage local banque (false) ou factor (true) : on n'écrase que
          // si la clé n'existe pas encore (seed ERP uniquement).
          if (name in next) continue;
          next[name] = factorable;
          changed = true;
        }
        if (changed) saveReglages(societeCode, { clientsAffactures: next });
      } catch {
        /* entité tréso absente : ignore */
      }
    }
  }

  // Journalisation non bloquante : un échec RLS / droit ne doit pas annuler
  // une sync déjà persistée (caches erp_*), sinon les profils divergent.
  {
    const { error: runErr } = await db.from("erp_cache_sync_runs").insert({
      source: mode === "light" ? "pennylane-light" : "pennylane-manual",
      status: "ok",
      societe_id: societeId,
      details: {
        syncedAt: now,
        societeCode,
        mode,
        sources,
        trialBalanceMonths: trialBalance ? trialBalance.length : undefined,
        clientInvoices: clientInvoices ? patch.clientInvoices.length : undefined,
        supplierInvoices: suppliers ? suppliers.invoices.length : undefined,
        supplierOpenComplete: suppliers ? suppliers.openIds != null : undefined,
        bankTransactions: bankSummary ? patch.bankTransactions.length : undefined,
        bankBalance: bankSummary ? patch.bankBalance : undefined,
        demandesAchat: demandesAchat ? demandesAchat.length : undefined,
        source: "pennylane-live",
      },
    });
    if (runErr) {
      console.warn("[pennylane-sync] erp_cache_sync_runs:", runErr.message);
    }
  }

  report(onProgress, {
    kind: "step",
    societeCode,
    step: "persist",
    status: "done",
    detail: sources
      ? "Sur mesure"
      : `Banque ${Math.round(patch.bankBalance)} € · ${mode === "light" ? "légère" : "complète"}`,
  });

  return {
    ...patch,
    ...(bankSummary
      ? {}
      : {
          bankBalance: prev.bankBalance,
          bankTransactions: prev.bankTransactions,
        }),
    clientInvoices: nextClientsFinal,
    supplierInvoices: nextSuppliers,
    mode,
  };
}

type SupplierBridgePayload = {
  items?: unknown[];
  suppliers_by_id?: Record<string, string>;
  refreshed_at?: string;
  meta?: { pages?: number; has_more?: boolean; open_only?: boolean };
};

type SupplierFetch = {
  invoices: SupplierInvoice[];
  raw: unknown[];
  /** Ids de toutes les factures non soldées ; null si la liste est incomplète. */
  openIds: Set<string> | null;
  refreshedAt?: string | undefined;
};

/**
 * Factures fournisseurs : les plus récentes (tri -id, 3 pages en légère, 25 en complète)
 * + toutes les non soldées (open_only, si le bridge le supporte).
 */
async function fetchSupplierInvoices(
  mode: SyncMode,
  bridgeOpts: { societe: string },
  pause: number,
): Promise<SupplierFetch> {
  const recent = await fetchPennylaneBridge<SupplierBridgePayload | unknown[]>(
    "supplier-invoices",
    {
      max_pages: mode === "light" ? 3 : 25,
      sort: "-id",
      with_suppliers: mode === "full" ? 1 : undefined,
    },
    bridgeOpts,
  );
  const recentRec = Array.isArray(recent) ? { items: recent } : recent;
  let openRec: SupplierBridgePayload | null = null;
  try {
    await sleep(pause);
    const open = await fetchPennylaneBridge<SupplierBridgePayload | unknown[]>(
      "supplier-invoices",
      { max_pages: 10, sort: "-id", open_only: 1 },
      bridgeOpts,
    );
    // Ancien bridge : open_only ignoré (pas d'écho dans meta) → on n'en tire rien.
    if (!Array.isArray(open) && open?.meta?.open_only === true) openRec = open;
  } catch (err) {
    console.warn("[pennylane-sync] supplier-invoices open_only:", (err as Error).message);
  }

  const byId = new Map<string, unknown>();
  for (const item of [...(recentRec?.items ?? []), ...(openRec?.items ?? [])]) {
    const id = (item as { id?: unknown } | null)?.id;
    if (id != null) byId.set(String(id), item);
  }
  const raw = [...byId.values()];
  const invoices = mapPennylaneSupplierInvoices({
    items: raw,
    suppliers_by_id: recentRec?.suppliers_by_id ?? {},
  });
  const openIds =
    openRec && openRec.meta?.has_more === false
      ? new Set((openRec.items ?? []).map((i) => String((i as { id?: unknown }).id)))
      : null;
  return { invoices, raw, openIds, refreshedAt: recentRec?.refreshed_at };
}

export async function syncErpCacheNow(societeCodes?: string[], options?: SyncProgressOptions) {
  const mode: SyncMode = options?.mode ?? "full";
  const list = getSocietes();
  const targets = societeCodes?.length
    ? list.filter((s) => societeCodes.includes(s.code))
    : list.filter((s) => s.actif);

  const results: Record<string, Awaited<ReturnType<typeof syncErpCacheForSociete>>> = {};
  for (const societe of targets) {
    if (Object.keys(results).length > 0) await sleep(mode === "light" ? 400 : 1000);
    // Sources Suivi seules : elles ne concernent que MESELEC.
    const suiviSeul = options?.sources?.every((s) => s === "salaires" || s === "demandes-achat");
    if (suiviSeul && societe.code !== "MESELEC") continue;
    results[societe.code] = await syncErpCacheForSociete(societe.code, societe.id, {
      ...options,
      mode,
    });
  }
  return results;
}

/** Jour civil Europe/Paris (YYYY-MM-DD). */
export function parisDayKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function needsDailySync(lastSyncAt?: string | null): boolean {
  if (!lastSyncAt) return true;
  const synced = new Date(lastSyncAt);
  if (Number.isNaN(synced.getTime())) return true;
  return parisDayKey(synced) !== parisDayKey();
}

/** Sync complète recommandée si absente ou > 7 jours. */
export function needsWeeklyFullSync(lastFullSyncAt?: string | null): boolean {
  if (!lastFullSyncAt) return true;
  const synced = new Date(lastFullSyncAt);
  if (Number.isNaN(synced.getTime())) return true;
  return Date.now() - synced.getTime() > 7 * 24 * 60 * 60 * 1000;
}

let dailySyncInFlight: Promise<{
  synced: string[];
  skipped: boolean;
  skippedCodes: string[];
}> | null = null;

/**
 * Sync légère automatique 1× / jour (Europe/Paris), fournisseurs récents / ouverts compris.
 * Historique fournisseurs complet + balance : via « Sync complète » en Réglages.
 */
export async function ensureDailyPennylaneSync(options?: {
  force?: boolean;
}): Promise<{ synced: string[]; skipped: boolean; skippedCodes: string[] }> {
  if (dailySyncInFlight) return dailySyncInFlight;

  dailySyncInFlight = (async () => {
    const force = options?.force === true;
    const list = getSocietes();
    const staleCodes = list
      .filter((s) => s.actif)
      .filter((s) => force || needsDailySync(getDafStoreForCode(s.code).lastSyncAt))
      .map((s) => s.code);

    if (!staleCodes.length) return { synced: [], skipped: true, skippedCodes: [] };

    const synced: string[] = [];
    const skippedCodes: string[] = [];

    for (const code of staleCodes) {
      const societe = list.find((s) => s.code === code);
      if (!societe) continue;
      if (synced.length > 0) await sleep(400);
      try {
        await syncErpCacheForSociete(societe.code, societe.id, { mode: "light" });
        synced.push(code);
      } catch (err) {
        const msg = (err as Error).message || "";
        if (/Clé Pennylane manquante/i.test(msg)) {
          skippedCodes.push(code);
          console.warn(`[pennylane-sync] skip ${code}: clé API absente`);
          continue;
        }
        throw err;
      }
    }

    return { synced, skipped: synced.length === 0, skippedCodes };
  })().finally(() => {
    dailySyncInFlight = null;
  });

  return dailySyncInFlight;
}
