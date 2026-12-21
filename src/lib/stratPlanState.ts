import { supabase } from "@/integrations/supabase/client";

/** Identifiant du plan affiché sur /strategie (une ligne de strat_plan_states). */
export const STRAT_PLAN_ID = "plan-2026-2032";
export const STRAT_PLAN_SRC = "/strategie/plan-2026-2032.html";

/** Préfixe des clés localStorage du modèle (reprises telles quelles de l'artifact). */
const LS_PREFIX = "meselec_";
/** Champs modifiés à rejouer au chargement (lu par le pont du modèle). */
const SESSION_INPUTS_KEY = "rms_strat_inputs";

export type StratPlanState = {
  v: 1;
  /** Clés meselec_* du modèle (valeurs brutes, JSON en chaîne). */
  ls: Record<string, string>;
  /** [id du champ, valeur par défaut, valeur saisie] */
  inputs: Array<[string, unknown, unknown]>;
};

export type StratPlanRow = {
  state: StratPlanState | null;
  updatedAt: Date | null;
};

export type StratPlanLoadResult =
  | { remote: true; row: StratPlanRow }
  /** Table absente (migration pas encore appliquée) ou erreur : sauvegarde locale seulement. */
  | { remote: false; reason: string };

// La table n'est pas (encore) dans les types générés.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function isStratPlanState(x: unknown): x is StratPlanState {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<StratPlanState>;
  return s.v === 1 && typeof s.ls === "object" && s.ls !== null && Array.isArray(s.inputs);
}

export async function loadStratPlanState(): Promise<StratPlanLoadResult> {
  const { data, error } = await db
    .from("strat_plan_states")
    .select("state, updated_at")
    .eq("id", STRAT_PLAN_ID)
    .maybeSingle();
  if (error) {
    return { remote: false, reason: error.message ?? "Erreur de chargement" };
  }
  const state = isStratPlanState(data?.state) ? data.state : null;
  return {
    remote: true,
    row: { state, updatedAt: data?.updated_at ? new Date(data.updated_at) : null },
  };
}

export async function saveStratPlanState(
  state: StratPlanState,
  userId: string | null,
): Promise<Date> {
  const { data, error } = await db
    .from("strat_plan_states")
    .upsert({ id: STRAT_PLAN_ID, state, updated_by: userId }, { onConflict: "id" })
    .select("updated_at")
    .single();
  if (error) throw new Error(error.message ?? "Enregistrement impossible");
  return data?.updated_at ? new Date(data.updated_at) : new Date();
}

/**
 * Prépare le stockage lu par le modèle AVANT de l'afficher : le modèle lit ses clés
 * localStorage de façon synchrone au démarrage. Un état serveur remplace l'état local.
 */
export function primeModelStorage(state: StratPlanState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (state) {
      const stale: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(LS_PREFIX)) stale.push(key);
      }
      for (const key of stale) window.localStorage.removeItem(key);
      for (const [key, value] of Object.entries(state.ls)) {
        if (key.startsWith(LS_PREFIX) && typeof value === "string") {
          window.localStorage.setItem(key, value);
        }
      }
      window.sessionStorage.setItem(SESSION_INPUTS_KEY, JSON.stringify(state.inputs));
    }
  } catch {
    // stockage indisponible (navigation privée) : le modèle démarre sur ses valeurs par défaut.
  }
}

/** Mémorise les champs modifiés pour un rechargement de la page sans serveur. */
export function rememberInputsLocally(state: StratPlanState): void {
  try {
    window.sessionStorage.setItem(SESSION_INPUTS_KEY, JSON.stringify(state.inputs));
    window.localStorage.setItem("rms_strat_inputs_local", JSON.stringify(state.inputs));
  } catch {
    // ignore
  }
}

/** État local (sans serveur) : clés meselec_* déjà en place + champs mémorisés. */
export function primeLocalInputs(): void {
  try {
    const raw = window.localStorage.getItem("rms_strat_inputs_local");
    if (raw) window.sessionStorage.setItem(SESSION_INPUTS_KEY, raw);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Historique des versions
// ---------------------------------------------------------------------------

export type StratPlanVersionKind = "manual" | "auto" | "restore";

export type StratPlanVersion = {
  id: string;
  label: string;
  kind: StratPlanVersionKind;
  createdAt: Date;
  createdByName: string | null;
};

export async function listStratPlanVersions(): Promise<StratPlanVersion[]> {
  const { data, error } = await db
    .from("strat_plan_versions")
    .select("id, label, kind, created_at, created_by_name")
    .eq("plan_id", STRAT_PLAN_ID)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message ?? "Historique indisponible");
  return (
    (data ?? []) as Array<{
      id: string;
      label: string | null;
      kind: string | null;
      created_at: string;
      created_by_name: string | null;
    }>
  ).map((r) => ({
    id: String(r.id),
    label: String(r.label ?? ""),
    kind: (r.kind ?? "manual") as StratPlanVersionKind,
    createdAt: new Date(String(r.created_at)),
    createdByName: r.created_by_name ?? null,
  }));
}

export async function createStratPlanVersion(args: {
  label: string;
  kind: StratPlanVersionKind;
  state: StratPlanState;
  userId: string | null;
  userName: string | null;
}): Promise<void> {
  const { error } = await db.from("strat_plan_versions").insert({
    plan_id: STRAT_PLAN_ID,
    label: args.label,
    kind: args.kind,
    state: args.state,
    created_by: args.userId,
    created_by_name: args.userName,
  });
  if (error) throw new Error(error.message ?? "Version non enregistrée");
}

export async function getStratPlanVersionState(id: string): Promise<StratPlanState> {
  const { data, error } = await db
    .from("strat_plan_versions")
    .select("state")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message ?? "Version introuvable");
  if (!isStratPlanState(data?.state)) throw new Error("Version illisible");
  return data.state;
}

export async function deleteStratPlanVersion(id: string): Promise<void> {
  const { error } = await db.from("strat_plan_versions").delete().eq("id", id);
  if (error) throw new Error(error.message ?? "Suppression impossible");
}

/** Une version automatique par jour : vrai si aucune version auto n'existe encore aujourd'hui. */
export async function needsDailyAutoVersion(): Promise<boolean> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const { count, error } = await db
    .from("strat_plan_versions")
    .select("id", { count: "exact", head: true })
    .eq("plan_id", STRAT_PLAN_ID)
    .eq("kind", "auto")
    .gte("created_at", start.toISOString());
  if (error) return false;
  return (count ?? 0) === 0;
}

/** Fichier JSON téléchargeable (copie de sécurité hors base). */
export function downloadStratPlanState(state: StratPlanState): void {
  const blob = new Blob(
    [JSON.stringify({ plan: STRAT_PLAN_ID, exportedAt: new Date().toISOString(), state }, null, 2)],
    {
      type: "application/json",
    },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  a.href = url;
  a.download = `strategie-${STRAT_PLAN_ID}-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseStratPlanFile(text: string): StratPlanState {
  const parsed = JSON.parse(text) as { state?: unknown };
  const state = parsed && typeof parsed === "object" && "state" in parsed ? parsed.state : parsed;
  if (!isStratPlanState(state)) throw new Error("Ce fichier n'est pas une sauvegarde du plan.");
  return state;
}
