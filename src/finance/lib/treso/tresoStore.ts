import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getSocieteByCode } from "@/finance/lib/societes";
import {
  DEFAULT_TRESO_REGLAGES,
  type TresoFluxAjustement,
  type TresoFluxManuel,
  type TresoReglages,
} from "@/finance/lib/treso/types";

/**
 * Données « Gestion tréso » : flux manuels, ajustements des flux Pennylane, réglages.
 * Cache localStorage immédiat + persistance Supabase (daf_treso_flux / daf_treso_reglages).
 */

type EntiteState = {
  manuels: TresoFluxManuel[];
  ajustements: Record<string, TresoFluxAjustement>;
  reglages: TresoReglages;
};

type CloudStatus = { state: "idle" | "loading" | "saving" | "ok" | "local"; message?: string };

const KEY_PREFIX = "meselec-finance-treso-v1-";
const entites = new Map<string, EntiteState>();
const listeners = new Set<() => void>();
let revision = 0;
let status: CloudStatus = { state: "idle" };
const loadedFromCloud = new Set<string>();
const dbIdByCode = new Map<string, string>();

function emit() {
  revision += 1;
  listeners.forEach((l) => l());
}

function mergeReglages(partial: Partial<TresoReglages> | undefined): TresoReglages {
  const merged: TresoReglages = {
    ...DEFAULT_TRESO_REGLAGES,
    ...(partial ?? {}),
    typesClients: { ...(partial?.typesClients ?? {}) },
    clientsAffactures: { ...(partial?.clientsAffactures ?? {}) },
    caProjeteParams: { ...(partial?.caProjeteParams ?? {}) },
    modelesFactureFactor: [
      ...(partial?.modelesFactureFactor ?? DEFAULT_TRESO_REGLAGES.modelesFactureFactor),
    ],
    horsEnveloppe: { ...(partial?.horsEnveloppe ?? {}) },
    enveloppes: { ...(partial?.enveloppes ?? {}) },
    repartitions: { ...(partial?.repartitions ?? {}) },
  };
  // v2 : échéance Pennylane par défaut (les réglages v1 l'avaient désactivée).
  if ((partial?.version ?? 1) < 2) merged.utiliserEcheancePennylane = true;
  // v3 : conditions factor du pilotage Excel (80 %, 1,4 %, versement à l'échéance).
  if ((partial?.version ?? 1) < 3) {
    merged.affacturageQuotite = DEFAULT_TRESO_REGLAGES.affacturageQuotite;
    merged.affacturageCommission = DEFAULT_TRESO_REGLAGES.affacturageCommission;
    merged.affacturageFraisFixes = DEFAULT_TRESO_REGLAGES.affacturageFraisFixes;
  }
  // v4 : nets payés en début de mois suivant (relevés MESELEC) ; un jour de paie personnalisé
  // (≠ 28, ancien défaut) reste dans le même mois.
  if ((partial?.version ?? 1) < 4) {
    const ancienDefaut = (partial?.socialNetJour ?? 28) === 28;
    merged.socialNetMoisSuivant = ancienDefaut;
    merged.socialNetJour = ancienDefaut
      ? DEFAULT_TRESO_REGLAGES.socialNetJour
      : merged.socialNetJour;
  }
  // v5 : modèles de facture Pennylane = factor (MESELEC 714536).
  if ((partial?.version ?? 1) < 5) {
    const seeded = new Set([
      ...(merged.modelesFactureFactor ?? []),
      ...DEFAULT_TRESO_REGLAGES.modelesFactureFactor,
    ]);
    merged.modelesFactureFactor = [...seeded];
  }
  merged.version = 5;
  return merged;
}

function loadLocal(code: string): EntiteState {
  const empty: EntiteState = { manuels: [], ajustements: {}, reglages: mergeReglages(undefined) };
  if (typeof window === "undefined") return empty;
  try {
    const raw = localStorage.getItem(KEY_PREFIX + code);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<EntiteState>;
    return {
      manuels: Array.isArray(parsed.manuels) ? parsed.manuels : [],
      ajustements: parsed.ajustements ?? {},
      reglages: mergeReglages(parsed.reglages),
    };
  } catch {
    return empty;
  }
}

function persistLocal(code: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY_PREFIX + code, JSON.stringify(entites.get(code)));
  } catch {
    /* quota / navigation privée */
  }
}

export function getTresoEntite(code: string, seuilParDefaut?: number): EntiteState {
  let e = entites.get(code);
  if (!e) {
    e = loadLocal(code);
    if (
      seuilParDefaut != null &&
      typeof window !== "undefined" &&
      !localStorage.getItem(KEY_PREFIX + code)
    ) {
      e.reglages.seuilConfort = seuilParDefaut;
    }
    entites.set(code, e);
  }
  return e;
}

function update(code: string, fn: (prev: EntiteState) => EntiteState) {
  entites.set(code, fn(getTresoEntite(code)));
  persistLocal(code);
  emit();
}

export function useTresoRevision(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => revision,
    () => 0,
  );
}

export function useTresoCloudStatus(): CloudStatus {
  useTresoRevision();
  return status;
}

/* ---------------- Supabase ---------------- */

type Row = {
  id: string;
  societe_id: string;
  ref_id: string | null;
  sens: string;
  categorie: string | null;
  libelle: string;
  montant_ht: number | string;
  taux_tva: number | string;
  date_flux: string | null;
  recurrence: string;
  recurrence_mois: number | null;
  recurrence_fin: string | null;
  statut: string | null;
  chantier: string | null;
  affacture: boolean | null;
  type_client: string | null;
  supprime: boolean;
};

type Result<T> = Promise<{ data: T | null; error: { message: string } | null }>;
type Untyped = {
  from: (table: string) => {
    select: (cols: string) => {
      in: (col: string, values: string[]) => Result<unknown[]>;
    };
    upsert: (v: unknown, o?: { onConflict?: string }) => Result<unknown>;
    delete: () => { eq: (col: string, v: string) => Result<unknown> };
  };
};
const db = supabase as unknown as Untyped;

async function resolveDbIds(codes: string[]): Promise<void> {
  const missing = codes.filter((c) => !dbIdByCode.has(c));
  if (!missing.length) return;
  const { data, error } = await db.from("daf_societes").select("id, code").in("code", missing);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as Array<{ id: string; code: string }>)
    dbIdByCode.set(row.code, row.id);
  for (const c of missing) {
    if (!dbIdByCode.has(c)) {
      const local = getSocieteByCode(c);
      if (local) dbIdByCode.set(c, local.id);
    }
  }
}

function setStatus(next: CloudStatus) {
  status = next;
  emit();
}

function cloudError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  setStatus({ state: "local", message: `Sauvegarde locale uniquement (${message})` });
}

export async function loadTresoFromCloud(codes: string[]): Promise<void> {
  const todo = codes.filter((c) => !loadedFromCloud.has(c));
  if (!todo.length) return;
  setStatus({ state: "loading" });
  try {
    await resolveDbIds(todo);
    const ids = todo.map((c) => dbIdByCode.get(c)).filter((v): v is string => Boolean(v));
    const codeById = new Map(todo.map((c) => [dbIdByCode.get(c), c]));
    const [fluxRes, reglRes] = await Promise.all([
      db.from("daf_treso_flux").select("*").in("societe_id", ids),
      db.from("daf_treso_reglages").select("societe_id, reglages").in("societe_id", ids),
    ]);
    if (fluxRes.error) throw new Error(fluxRes.error.message);
    if (reglRes.error) throw new Error(reglRes.error.message);

    const byCode = new Map<string, EntiteState>();
    for (const code of todo) {
      const local = getTresoEntite(code);
      byCode.set(code, { manuels: [], ajustements: {}, reglages: local.reglages });
    }
    for (const r of (reglRes.data ?? []) as Array<{
      societe_id: string;
      reglages: Partial<TresoReglages>;
    }>) {
      const code = codeById.get(r.societe_id);
      if (code) byCode.get(code)!.reglages = mergeReglages(r.reglages);
    }
    for (const row of (fluxRes.data ?? []) as Row[]) {
      const code = codeById.get(row.societe_id);
      if (!code) continue;
      const st = byCode.get(code)!;
      if (row.ref_id) st.ajustements[row.ref_id] = rowToAjustement(row, code);
      else if (!row.supprime) st.manuels.push(rowToManuel(row, code));
    }
    for (const [code, st] of byCode) {
      const local = getTresoEntite(code);
      // Première connexion : on pousse ce qui n'existait qu'en local.
      const cloudEmpty = !st.manuels.length && !Object.keys(st.ajustements).length;
      if (cloudEmpty && (local.manuels.length || Object.keys(local.ajustements).length)) {
        entites.set(code, local);
        void pushAll(code);
      } else {
        entites.set(code, st);
      }
      persistLocal(code);
      loadedFromCloud.add(code);
    }
    setStatus({ state: "ok" });
  } catch (err) {
    cloudError(err);
  }
}

async function pushAll(code: string) {
  const st = getTresoEntite(code);
  for (const m of st.manuels) await saveManuelCloud(code, m);
  for (const a of Object.values(st.ajustements)) await saveAjustementCloud(code, a);
  await saveReglagesCloud(code, st.reglages);
}

function compteFromForecastId(id: string): string | undefined {
  // fcst:MESELEC:451600000:2026-10
  const m = /^fcst:[^:]+:([^:]+):\d{4}-\d{2}$/.exec(id);
  return m?.[1];
}

function rowToManuel(row: Row, code: string): TresoFluxManuel {
  return {
    id: row.id,
    societeCode: code,
    sens: row.sens === "entree" ? "entree" : "sortie",
    categorie: (row.categorie ?? "fournisseurs") as TresoFluxManuel["categorie"],
    libelle: row.libelle,
    compte: compteFromForecastId(row.id),
    montantHt: Number(row.montant_ht) || 0,
    tauxTva: Number(row.taux_tva) || 0,
    date: row.date_flux ?? new Date().toISOString().slice(0, 10),
    recurrence: row.recurrence as TresoFluxManuel["recurrence"],
    recurrenceMois: row.recurrence_mois ?? undefined,
    recurrenceFin: row.recurrence_fin ?? undefined,
    statut: (row.statut ?? "certain") as TresoFluxManuel["statut"],
    chantier: row.chantier ?? undefined,
    affacture: row.affacture ?? undefined,
    typeClient: (row.type_client ?? undefined) as TresoFluxManuel["typeClient"],
  };
}

function rowToAjustement(row: Row, code: string): TresoFluxAjustement {
  const montant = Number(row.montant_ht);
  return {
    refId: row.ref_id!,
    societeCode: code,
    date: row.date_flux ?? undefined,
    // montant_ht > 0 sur un ajustement = override du montant estimé (ex. total DSN).
    montant: Number.isFinite(montant) && montant > 0 ? montant : undefined,
    statut: (row.statut ?? undefined) as TresoFluxAjustement["statut"],
    affacture: row.affacture ?? undefined,
    typeClient: (row.type_client ?? undefined) as TresoFluxAjustement["typeClient"],
    categorie: (row.categorie ?? undefined) as TresoFluxAjustement["categorie"],
    chantier: row.chantier ?? undefined,
    supprime: row.supprime || undefined,
  };
}

async function withDbId(code: string): Promise<string> {
  await resolveDbIds([code]);
  const id = dbIdByCode.get(code);
  if (!id) throw new Error(`Société ${code} introuvable en base`);
  return id;
}

async function saveManuelCloud(code: string, m: TresoFluxManuel) {
  try {
    const societeId = await withDbId(code);
    const { error } = await db.from("daf_treso_flux").upsert(
      {
        id: m.id,
        societe_id: societeId,
        ref_id: null,
        sens: m.sens,
        categorie: m.categorie,
        libelle: m.libelle,
        montant_ht: m.montantHt,
        taux_tva: m.tauxTva,
        date_flux: m.date,
        recurrence: m.recurrence,
        recurrence_mois: m.recurrenceMois ?? null,
        recurrence_fin: m.recurrenceFin || null,
        statut: m.statut,
        chantier: m.chantier || null,
        affacture: m.affacture ?? null,
        type_client: m.typeClient ?? null,
        supprime: false,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    if (status.state !== "ok") setStatus({ state: "ok" });
  } catch (err) {
    cloudError(err);
  }
}

async function saveAjustementCloud(code: string, a: TresoFluxAjustement) {
  try {
    const societeId = await withDbId(code);
    const { error } = await db.from("daf_treso_flux").upsert(
      {
        societe_id: societeId,
        ref_id: a.refId,
        categorie: a.categorie ?? null,
        date_flux: a.date ?? null,
        montant_ht: a.montant != null && a.montant > 0 ? a.montant : 0,
        statut: a.statut ?? null,
        affacture: a.affacture ?? null,
        type_client: a.typeClient ?? null,
        chantier: a.chantier ?? null,
        supprime: Boolean(a.supprime),
      },
      { onConflict: "societe_id,ref_id" },
    );
    if (error) throw new Error(error.message);
    if (status.state !== "ok") setStatus({ state: "ok" });
  } catch (err) {
    cloudError(err);
  }
}

async function saveReglagesCloud(code: string, reglages: TresoReglages) {
  try {
    const societeId = await withDbId(code);
    const { error } = await db
      .from("daf_treso_reglages")
      .upsert({ societe_id: societeId, reglages }, { onConflict: "societe_id" });
    if (error) throw new Error(error.message);
    if (status.state !== "ok") setStatus({ state: "ok" });
  } catch (err) {
    cloudError(err);
  }
}

/* ---------------- Mutations ---------------- */

export function saveManuel(m: TresoFluxManuel) {
  update(m.societeCode, (prev) => ({
    ...prev,
    manuels: prev.manuels.some((x) => x.id === m.id)
      ? prev.manuels.map((x) => (x.id === m.id ? m : x))
      : [...prev.manuels, m],
  }));
  void saveManuelCloud(m.societeCode, m);
}

export function saveManuels(list: TresoFluxManuel[]) {
  for (const m of list) {
    update(m.societeCode, (prev) => ({ ...prev, manuels: [...prev.manuels, m] }));
  }
  void Promise.all(list.map((m) => saveManuelCloud(m.societeCode, m)));
}

/**
 * Complète le prévu Excel :
 * - `align:…` : upsert (crée ou met à jour montant / date / libellé)
 * - `fcst:…` : n'ajoute que si absent (ne touche pas au travail déjà fait)
 */
export function mergeForecastManuels(list: TresoFluxManuel[]): {
  added: number;
  updated: number;
  skipped: number;
} {
  const byCode = new Map<string, TresoFluxManuel[]>();
  for (const m of list) {
    const arr = byCode.get(m.societeCode) ?? [];
    arr.push(m);
    byCode.set(m.societeCode, arr);
  }
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const [code, batch] of byCode) {
    const existingById = new Map(getTresoEntite(code).manuels.map((m) => [m.id, m]));
    const toAdd: TresoFluxManuel[] = [];
    const toUpdate: TresoFluxManuel[] = [];
    for (const m of batch) {
      const prev = existingById.get(m.id);
      if (!prev) {
        toAdd.push(m);
        continue;
      }
      const canUpsert = m.id.startsWith("align:");
      if (!canUpsert) {
        skipped += 1;
        continue;
      }
      const changed =
        prev.montantHt !== m.montantHt ||
        prev.tauxTva !== m.tauxTva ||
        prev.date !== m.date ||
        prev.libelle !== m.libelle ||
        prev.statut !== m.statut;
      if (!changed) {
        skipped += 1;
        continue;
      }
      toUpdate.push(m);
    }
    if (toAdd.length || toUpdate.length) {
      update(code, (prev) => {
        const byId = new Map(prev.manuels.map((x) => [x.id, x]));
        for (const m of toUpdate) byId.set(m.id, m);
        for (const m of toAdd) byId.set(m.id, m);
        return { ...prev, manuels: [...byId.values()] };
      });
      added += toAdd.length;
      updated += toUpdate.length;
      void Promise.all([...toAdd, ...toUpdate].map((m) => saveManuelCloud(code, m)));
    }
  }
  return { added, updated, skipped };
}

export function deleteManuel(code: string, id: string) {
  update(code, (prev) => ({ ...prev, manuels: prev.manuels.filter((x) => x.id !== id) }));
  void (async () => {
    try {
      const { error } = await db.from("daf_treso_flux").delete().eq("id", id);
      if (error) throw new Error(error.message);
    } catch (err) {
      cloudError(err);
    }
  })();
}

const pendingAdj = new Map<string, ReturnType<typeof setTimeout>>();

export function setAjustement(
  code: string,
  refId: string,
  patch: Partial<Omit<TresoFluxAjustement, "refId" | "societeCode">> | null,
) {
  update(code, (prev) => {
    const ajustements = { ...prev.ajustements };
    if (patch === null) {
      ajustements[refId] = { refId, societeCode: code };
    } else {
      ajustements[refId] = { ...(ajustements[refId] ?? { refId, societeCode: code }), ...patch };
    }
    return { ...prev, ajustements };
  });
  const key = `${code}|${refId}`;
  clearTimeout(pendingAdj.get(key));
  pendingAdj.set(
    key,
    setTimeout(() => {
      pendingAdj.delete(key);
      const a = getTresoEntite(code).ajustements[refId];
      if (a) void saveAjustementCloud(code, a);
    }, 400),
  );
}

const pendingRegl = new Map<string, ReturnType<typeof setTimeout>>();

export function saveReglages(code: string, patch: Partial<TresoReglages>) {
  update(code, (prev) => ({ ...prev, reglages: { ...prev.reglages, ...patch } }));
  clearTimeout(pendingRegl.get(code));
  pendingRegl.set(
    code,
    setTimeout(() => {
      pendingRegl.delete(code);
      void saveReglagesCloud(code, getTresoEntite(code).reglages);
    }, 500),
  );
}

/** DA / facture hors enveloppe budget : s'ajoute au prévu au lieu de le consommer. */
export function setHorsEnveloppe(code: string, fluxId: string, hors: boolean) {
  const cur = { ...(getTresoEntite(code).reglages.horsEnveloppe ?? {}) };
  if (hors) cur[fluxId] = true;
  else delete cur[fluxId];
  saveReglages(code, { horsEnveloppe: cur });
}

/** Marque une ligne manuelle comme enveloppe budget (ou non). */
export function setManuelEnveloppe(code: string, manuelId: string, value: boolean) {
  saveReglages(code, {
    enveloppes: { ...(getTresoEntite(code).reglages.enveloppes ?? {}), [manuelId]: value },
  });
}
