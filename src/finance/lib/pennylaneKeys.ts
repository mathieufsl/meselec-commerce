import { useSyncExternalStore } from "react";
import { normalizeSocieteCode } from "@/finance/lib/societes";

const STORAGE_KEY = "finance.pennylaneApiKeys";

type KeyMap = Record<string, string>;

const listeners = new Set<() => void>();
let keys: KeyMap = {};

function emit() {
  listeners.forEach((l) => l());
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    /* ignore */
  }
}

function load() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const next: KeyMap = {};
    for (const [code, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) {
        next[normalizeSocieteCode(code)] = value.trim();
      }
    }
    keys = next;
  } catch {
    /* ignore */
  }
}

if (typeof window !== "undefined") {
  load();
}

export function getPennylaneApiKeys(): KeyMap {
  return keys;
}

export function getPennylaneApiKey(code: string): string | null {
  const value = keys[normalizeSocieteCode(code)];
  return value?.trim() || null;
}

export function hasPennylaneApiKey(code: string): boolean {
  return Boolean(getPennylaneApiKey(code));
}

export function setPennylaneApiKey(code: string, apiKey: string | null): void {
  const normalized = normalizeSocieteCode(code);
  if (!normalized) return;
  const next = { ...keys };
  const trimmed = apiKey?.trim() ?? "";
  if (!trimmed) delete next[normalized];
  else next[normalized] = trimmed;
  keys = next;
  persist();
  emit();
}

export function clearPennylaneApiKey(code: string): void {
  setPennylaneApiKey(code, null);
}

export function replacePennylaneApiKeys(map: KeyMap): void {
  const next: KeyMap = {};
  for (const [code, value] of Object.entries(map)) {
    if (typeof value === "string" && value.trim()) {
      next[normalizeSocieteCode(code)] = value.trim();
    }
  }
  keys = next;
  persist();
  emit();
}

export function subscribePennylaneApiKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePennylaneApiKeys(): KeyMap {
  return useSyncExternalStore(subscribePennylaneApiKeys, getPennylaneApiKeys, () => ({}));
}

export function maskPennylaneApiKey(code: string): string {
  const value = getPennylaneApiKey(code);
  if (!value) return "";
  if (value.length <= 8) return "••••••••";
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}
