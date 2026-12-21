import { useSyncExternalStore } from "react";

export type DafSociete = {
  id: string;
  code: string;
  nom: string;
  groupe: string;
  siren?: string | null;
  /** Nom du secret Edge Function finance (1 Company API token / société). */
  pennylaneKeyEnv: string;
  actif: boolean;
};

export type SocieteInput = {
  code: string;
  nom: string;
  groupe?: string;
  siren?: string | null;
  actif?: boolean;
};

const STORAGE_KEY = "finance.dafSocietes";
const CODE_RE = /^[A-Z0-9_]{2,32}$/;

/** Seed aligné sur daf_societes (Supabase finance). */
export const SEED_DAF_SOCIETES: DafSociete[] = [
  {
    id: "a0000001-0000-4000-8000-000000000001",
    code: "MESELEC",
    nom: "MESELEC",
    groupe: "BTP",
    siren: "903042497",
    pennylaneKeyEnv: "PENNYLANE_API_KEY",
    actif: true,
  },
  {
    id: "a0000002-0000-4000-8000-000000000002",
    code: "MESTP",
    nom: "MESTP",
    groupe: "BTP",
    pennylaneKeyEnv: "PENNYLANE_MESTP_API_KEY",
    actif: true,
  },
  {
    id: "a0000003-0000-4000-8000-000000000003",
    code: "MESTERTIAIRE",
    nom: "MESTERTIAIRE",
    groupe: "BTP",
    pennylaneKeyEnv: "PENNYLANE_MESTERTIAIRE_API_KEY",
    actif: true,
  },
];

export const DEFAULT_SOCIETE_ID = SEED_DAF_SOCIETES[0]!.id;

const listeners = new Set<() => void>();
let societesList: DafSociete[] = cloneSeed();
let byId: Record<string, DafSociete> = indexById(societesList);
let byCode: Record<string, DafSociete> = indexByCode(societesList);

function cloneSeed(): DafSociete[] {
  return SEED_DAF_SOCIETES.map((s) => ({ ...s }));
}

function indexById(list: DafSociete[]): Record<string, DafSociete> {
  return Object.fromEntries(list.map((s) => [s.id, s]));
}

function indexByCode(list: DafSociete[]): Record<string, DafSociete> {
  return Object.fromEntries(list.map((s) => [s.code, s]));
}

function emit() {
  listeners.forEach((l) => l());
}

function rebuildIndexes() {
  byId = indexById(societesList);
  byCode = indexByCode(societesList);
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(societesList));
  } catch {
    /* ignore */
  }
}

function setList(next: DafSociete[]) {
  societesList = next;
  rebuildIndexes();
  persist();
  emit();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStored(raw: string): DafSociete[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const out: DafSociete[] = [];
    for (const item of parsed) {
      if (!isRecord(item)) continue;
      const id = typeof item["id"] === "string" ? item["id"] : "";
      const code =
        typeof item["code"] === "string" ? normalizeSocieteCode(item["code"]) : "";
      const nom = typeof item["nom"] === "string" ? item["nom"].trim() : "";
      if (!id || !CODE_RE.test(code) || !nom) continue;
      const groupeRaw = item["groupe"];
      const sirenRaw = item["siren"];
      let siren: string | null = null;
      if (typeof sirenRaw === "string" && sirenRaw.trim()) siren = sirenRaw.trim();
      else if (sirenRaw === null) siren = null;
      out.push({
        id,
        code,
        nom,
        groupe:
          typeof groupeRaw === "string" && groupeRaw.trim() ? groupeRaw.trim() : "BTP",
        siren,
        pennylaneKeyEnv: pennylaneKeyEnvForCode(code),
        actif: item["actif"] !== false,
      });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function loadFromStorage() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = parseStored(raw);
    if (parsed) {
      societesList = parsed;
      rebuildIndexes();
    }
  } catch {
    /* ignore */
  }
}

if (typeof window !== "undefined") {
  loadFromStorage();
}

export function normalizeSocieteCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
}

export function pennylaneKeyEnvForCode(code: string): string {
  const normalized = normalizeSocieteCode(code);
  if (normalized === "MESELEC") return "PENNYLANE_API_KEY";
  return `PENNYLANE_${normalized}_API_KEY`;
}

export function validateSocieteInput(
  input: SocieteInput,
  opts?: { excludeId?: string },
): string | null {
  const code = normalizeSocieteCode(input.code);
  if (!CODE_RE.test(code)) {
    return "Code invalide (2–32 caractères A-Z, 0-9, _).";
  }
  const nom = input.nom.trim();
  if (!nom) return "Le nom est obligatoire.";
  const siren = input.siren?.trim() ?? "";
  if (siren && !/^\d{9}$/.test(siren)) {
    return "SIREN invalide (9 chiffres).";
  }
  const clash = societesList.find(
    (s) => s.code === code && s.id !== opts?.excludeId,
  );
  if (clash) return `Le code ${code} existe déjà.`;
  return null;
}

export function getSocietes(): DafSociete[] {
  return societesList;
}

export function getSocieteById(id: string): DafSociete | undefined {
  return byId[id];
}

export function getSocieteByCode(code: string): DafSociete | undefined {
  return byCode[normalizeSocieteCode(code)];
}

export function subscribeSocietes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSocietes(): DafSociete[] {
  return useSyncExternalStore(subscribeSocietes, getSocietes, () => SEED_DAF_SOCIETES);
}

export function addSociete(input: SocieteInput): DafSociete {
  const error = validateSocieteInput(input);
  if (error) throw new Error(error);
  const code = normalizeSocieteCode(input.code);
  const row: DafSociete = {
    id: crypto.randomUUID(),
    code,
    nom: input.nom.trim(),
    groupe: (input.groupe?.trim() || "BTP"),
    siren: input.siren?.trim() || null,
    pennylaneKeyEnv: pennylaneKeyEnvForCode(code),
    actif: input.actif !== false,
  };
  setList([...societesList, row]);
  return row;
}

export function updateSociete(
  id: string,
  patch: Partial<Pick<DafSociete, "nom" | "groupe" | "siren" | "actif">>,
): DafSociete {
  const current = byId[id];
  if (!current) throw new Error("Société introuvable.");
  const nextNom = patch.nom !== undefined ? patch.nom : current.nom;
  const nextSiren =
    patch.siren !== undefined
      ? patch.siren?.trim() || null
      : current.siren ?? null;
  if (nextSiren && nextSiren.length === 9 && !/^\d{9}$/.test(nextSiren)) {
    throw new Error("SIREN invalide (9 chiffres).");
  }
  if (nextSiren && nextSiren.length > 0 && nextSiren.length < 9 && !/^\d+$/.test(nextSiren)) {
    throw new Error("SIREN invalide (chiffres uniquement).");
  }
  if (patch.actif === false) {
    const activeCount = societesList.filter((s) => s.actif && s.id !== id).length;
    if (current.actif && activeCount < 1) {
      throw new Error("Au moins une société active est requise.");
    }
  }
  const updated: DafSociete = {
    ...current,
    nom: nextNom,
    groupe: patch.groupe !== undefined ? patch.groupe.trim() || "BTP" : current.groupe,
    siren: nextSiren,
    actif: patch.actif !== undefined ? patch.actif : current.actif,
    pennylaneKeyEnv: pennylaneKeyEnvForCode(current.code),
  };
  setList(societesList.map((s) => (s.id === id ? updated : s)));
  return updated;
}

export function setSocieteActif(id: string, actif: boolean): DafSociete {
  return updateSociete(id, { actif });
}

export function removeSociete(id: string): DafSociete {
  const current = byId[id];
  if (!current) throw new Error("Société introuvable.");
  const activeCount = societesList.filter((s) => s.actif).length;
  if (current.actif && activeCount <= 1) {
    throw new Error("Impossible de supprimer la dernière société active.");
  }
  setList(societesList.filter((s) => s.id !== id));
  return current;
}

/** Restore a previously removed société (undo). */
export function restoreSociete(row: DafSociete): void {
  if (byId[row.id] || byCode[row.code]) return;
  setList([...societesList, { ...row, pennylaneKeyEnv: pennylaneKeyEnvForCode(row.code) }]);
}

export function replaceSocietes(list: DafSociete[]): void {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("Liste de sociétés vide.");
  }
  const normalized = list.map((s) => ({
    ...s,
    code: normalizeSocieteCode(s.code),
    nom: s.nom.trim(),
    groupe: s.groupe?.trim() || "BTP",
    pennylaneKeyEnv: pennylaneKeyEnvForCode(s.code),
    actif: s.actif !== false,
  }));
  if (!normalized.some((s) => s.actif)) {
    throw new Error("Au moins une société active est requise.");
  }
  setList(normalized);
}

export function resetSocietesToSeed(): void {
  setList(cloneSeed());
}

/**
 * Live array proxy — methods/indexing always hit the current registry.
 * Prefer getSocietes() / useSocietes() in new code.
 */
export const DAF_SOCIETES: DafSociete[] = new Proxy([] as DafSociete[], {
  get(_target, prop, _receiver) {
    const list = societesList;
    if (prop === Symbol.iterator) return list[Symbol.iterator].bind(list);
    if (prop === "length") return list.length;
    if (typeof prop === "string" && /^\d+$/.test(prop)) {
      return list[Number(prop)];
    }
    const value = Reflect.get(list, prop, list);
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(list) : value;
  },
  set() {
    return false;
  },
  has(_target, prop) {
    if (typeof prop === "string" && /^\d+$/.test(prop)) {
      return Number(prop) < societesList.length;
    }
    return Reflect.has(societesList, prop);
  },
  ownKeys() {
    return Reflect.ownKeys(societesList);
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(societesList, prop);
  },
});

/** Live id lookup proxy. */
export const DAF_SOCIETE_BY_ID: Record<string, DafSociete> = new Proxy(
  {} as Record<string, DafSociete>,
  {
    get(_t, id: string | symbol) {
      if (typeof id !== "string") return undefined;
      return byId[id];
    },
    has(_t, id: string | symbol) {
      return typeof id === "string" && id in byId;
    },
    ownKeys() {
      return Reflect.ownKeys(byId);
    },
    getOwnPropertyDescriptor(_t, id) {
      if (typeof id !== "string" || !(id in byId)) return undefined;
      return { configurable: true, enumerable: true, value: byId[id] };
    },
  },
);

/** Live code lookup proxy. */
export const DAF_SOCIETE_BY_CODE: Record<string, DafSociete> = new Proxy(
  {} as Record<string, DafSociete>,
  {
    get(_t, code: string | symbol) {
      if (typeof code !== "string") return undefined;
      return byCode[normalizeSocieteCode(code)] ?? byCode[code];
    },
    has(_t, code: string | symbol) {
      if (typeof code !== "string") return false;
      return normalizeSocieteCode(code) in byCode || code in byCode;
    },
    ownKeys() {
      return Reflect.ownKeys(byCode);
    },
    getOwnPropertyDescriptor(_t, code) {
      if (typeof code !== "string") return undefined;
      const key = normalizeSocieteCode(code) in byCode ? normalizeSocieteCode(code) : code;
      if (!(key in byCode)) return undefined;
      return { configurable: true, enumerable: true, value: byCode[key] };
    },
  },
);

export function societeLabel(ids: string[]): string {
  if (ids.length === 0) return "";
  if (ids.length === 1) return getSocieteById(ids[0]!)?.code ?? "";
  return `${ids.length} sociétés`;
}
