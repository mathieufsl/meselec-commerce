import { supabase as typedSupabase } from "@/integrations/supabase/client";
import {
  getDafStoreForCode,
  getLastLocalSaveAt,
  normalizeDafStoreSnapshot,
  replaceDafStoreForCode,
} from "@/finance/lib/dafStore";
import type { DafStore } from "@/finance/lib/dafTypes";
import { DAF_SOCIETES } from "@/finance/lib/societes";

// Les types Supabase générés du projet sont vides ; cette migration est typée localement.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabase = typedSupabase as any;

const META_KEY = "meselec-finance-daf-cloud-meta-v1";
const DEBOUNCE_MS = 2500;

type SnapshotRow = {
  societe_id: string;
  snapshot: unknown;
  updated_at: string;
};

type CloudMeta = Record<string, { updatedAt?: string; localUpdatedAt?: string }>;

let hydratePromise: Promise<{ count: number; updatedAt: string | null }> | null = null;
let lastCloudSyncAt: string | null = null;
let lastCloudSyncError: string | null = null;
let cloudSyncing = false;
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const dirtyCodes = new Set<string>();

function societesForCodes(codes: string[]) {
  const wanted = new Set(codes);
  return DAF_SOCIETES.filter((societe) => wanted.has(societe.code));
}

function readMeta(): CloudMeta {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CloudMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeMeta(meta: CloudMeta) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

function markCodeSynced(code: string, updatedAt: string) {
  const meta = readMeta();
  meta[code] = { ...(meta[code] ?? {}), updatedAt, localUpdatedAt: updatedAt };
  writeMeta(meta);
  lastCloudSyncAt = updatedAt;
}

export function getCloudSyncStatus(): {
  lastCloudSyncAt: string | null;
  lastLocalSaveAt: string | null;
  syncing: boolean;
  error: string | null;
  pendingCodes: string[];
} {
  return {
    lastCloudSyncAt,
    lastLocalSaveAt: getLastLocalSaveAt(),
    syncing: cloudSyncing,
    error: lastCloudSyncError,
    pendingCodes: [...dirtyCodes],
  };
}

export async function saveDafCloudSnapshots(codes: string[]): Promise<{
  count: number;
  updatedAt: string;
}> {
  const societes = societesForCodes(codes);
  if (!societes.length) throw new Error("Aucune société à sauvegarder.");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Connexion requise pour sauvegarder dans le cloud.");

  const updatedAt = new Date().toISOString();
  const rows = societes.map((societe) => ({
    societe_id: societe.id,
    snapshot: getDafStoreForCode(societe.code),
    updated_by: user.id,
    updated_at: updatedAt,
  }));

  cloudSyncing = true;
  lastCloudSyncError = null;
  try {
    const { error } = await supabase
      .from("daf_store_snapshots")
      .upsert(rows, { onConflict: "societe_id" });
    if (error) throw new Error(error.message);

    for (const societe of societes) {
      markCodeSynced(societe.code, updatedAt);
      dirtyCodes.delete(societe.code);
    }
    return { count: rows.length, updatedAt };
  } catch (err) {
    lastCloudSyncError = err instanceof Error ? err.message : "Sauvegarde cloud impossible.";
    throw err;
  } finally {
    cloudSyncing = false;
  }
}

export async function loadDafCloudSnapshots(codes: string[]): Promise<{
  count: number;
  updatedAt: string | null;
}> {
  const societes = societesForCodes(codes);
  if (!societes.length) throw new Error("Aucune société à restaurer.");

  const { data, error } = await supabase
    .from("daf_store_snapshots")
    .select("societe_id, snapshot, updated_at")
    .in(
      "societe_id",
      societes.map((societe) => societe.id),
    );
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as SnapshotRow[];
  const byId = new Map(societes.map((societe) => [societe.id, societe]));
  let updatedAt: string | null = null;

  for (const row of rows) {
    const societe = byId.get(row.societe_id);
    if (!societe || !row.snapshot || typeof row.snapshot !== "object") continue;
    const normalized = normalizeDafStoreSnapshot(row.snapshot as Partial<DafStore>, societe.code);
    replaceDafStoreForCode(societe.code, normalized, { skipCloudPersist: true });
    markCodeSynced(societe.code, row.updated_at);
    if (!updatedAt || row.updated_at > updatedAt) updatedAt = row.updated_at;
  }

  return { count: rows.length, updatedAt };
}

/**
 * Au démarrage : si le cloud est plus récent que la dernière sync connue localement,
 * on restaure (source de vérité). Sinon on garde le localStorage.
 */
export async function hydrateDafStoresFromCloud(
  codes = DAF_SOCIETES.map((s) => s.code),
): Promise<{ count: number; updatedAt: string | null }> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const societes = societesForCodes(codes);
    if (!societes.length) return { count: 0, updatedAt: null };

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { count: 0, updatedAt: null };

    const { data, error } = await supabase
      .from("daf_store_snapshots")
      .select("societe_id, snapshot, updated_at")
      .in(
        "societe_id",
        societes.map((societe) => societe.id),
      );
    if (error) {
      lastCloudSyncError = error.message;
      return { count: 0, updatedAt: null };
    }

    const rows = (data ?? []) as SnapshotRow[];
    const byId = new Map(societes.map((societe) => [societe.id, societe]));
    const meta = readMeta();
    let applied = 0;
    let updatedAt: string | null = null;

    for (const row of rows) {
      const societe = byId.get(row.societe_id);
      if (!societe || !row.snapshot || typeof row.snapshot !== "object") continue;
      const localMeta = meta[societe.code];
      const cloudSyncedAt = localMeta?.updatedAt;
      const localUpdatedAt = localMeta?.localUpdatedAt;

      // Déjà à jour vs cloud.
      if (cloudSyncedAt && cloudSyncedAt >= row.updated_at) {
        if (!updatedAt || row.updated_at > updatedAt) updatedAt = row.updated_at;
        continue;
      }

      // Modifications locales plus récentes que le cloud → garder local et pousser.
      if (localUpdatedAt && localUpdatedAt > row.updated_at) {
        dirtyCodes.add(societe.code);
        scheduleDafCloudPersist(societe.code);
        if (!updatedAt || row.updated_at > updatedAt) updatedAt = row.updated_at;
        continue;
      }

      const normalized = normalizeDafStoreSnapshot(row.snapshot as Partial<DafStore>, societe.code);
      replaceDafStoreForCode(societe.code, normalized, { skipCloudPersist: true });
      markCodeSynced(societe.code, row.updated_at);
      applied += 1;
      if (!updatedAt || row.updated_at > updatedAt) updatedAt = row.updated_at;
    }

    return { count: applied, updatedAt };
  })().finally(() => {
    // Allow a later re-hydrate after logout/login.
    setTimeout(() => {
      hydratePromise = null;
    }, 0);
  });

  return hydratePromise;
}

async function flushDirtyCodes() {
  const codes = [...dirtyCodes];
  if (!codes.length) return;
  try {
    await saveDafCloudSnapshots(codes);
  } catch {
    // Erreur déjà stockée ; retry au prochain edit.
  }
}

/** Debounce 2.5s après chaque mutation locale. */
export function scheduleDafCloudPersist(code: string) {
  if (typeof window === "undefined") return;
  dirtyCodes.add(code);
  const existing = pendingTimers.get(code);
  if (existing) clearTimeout(existing);
  pendingTimers.set(
    code,
    setTimeout(() => {
      pendingTimers.delete(code);
      void flushDirtyCodes();
    }, DEBOUNCE_MS),
  );
}

export function flushDafCloudPersistNow() {
  for (const timer of pendingTimers.values()) clearTimeout(timer);
  pendingTimers.clear();
  return flushDirtyCodes();
}
