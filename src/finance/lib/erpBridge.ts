/** Bridge Pennylane (edge function finance) — pas de lien ERP. */

import { getPennylaneApiKey } from "@/finance/lib/pennylaneKeys";

const FALLBACK_BRIDGE_URL = "https://tewhgpsuwjlufqbeiwen.supabase.co/functions/v1/daf-bridge";

const DAF_BRIDGE_URL =
  (import.meta.env["VITE_DAF_BRIDGE_URL"] as string | undefined) ||
  (import.meta.env["VITE_ERP_BRIDGE_URL"] as string | undefined) ||
  process.env["VITE_DAF_BRIDGE_URL"] ||
  process.env["VITE_ERP_BRIDGE_URL"] ||
  FALLBACK_BRIDGE_URL;
const DAF_BRIDGE_KEY =
  (import.meta.env["VITE_DAF_BRIDGE_KEY"] as string | undefined) ||
  (import.meta.env["VITE_ERP_BRIDGE_KEY"] as string | undefined) ||
  process.env["VITE_DAF_BRIDGE_KEY"] ||
  process.env["VITE_ERP_BRIDGE_KEY"];

export type DafBridgeEndpoint =
  | "trial-balance"
  | "client-invoices"
  | "client-invoice"
  | "ca-projete"
  | "supplier-invoices"
  | "supplier-invoice"
  | "bank-summary"
  | "bank-transactions"
  | "masse-salariale"
  | "demandes-achat";

export async function fetchPennylaneBridge<T = unknown>(
  endpoint: DafBridgeEndpoint,
  params?: Record<string, string | number | boolean | undefined>,
  options?: { societe?: string },
): Promise<T> {
  if (!DAF_BRIDGE_URL) throw new Error("VITE_DAF_BRIDGE_URL manquante");
  if (!DAF_BRIDGE_KEY) throw new Error("VITE_DAF_BRIDGE_KEY manquante");

  const url = new URL(DAF_BRIDGE_URL);
  url.searchParams.set("endpoint", endpoint);
  if (options?.societe) url.searchParams.set("societe", options.societe);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }

  const headers: Record<string, string> = {
    "x-daf-bridge-key": DAF_BRIDGE_KEY,
    Accept: "application/json",
  };
  if (options?.societe) {
    const localKey = getPennylaneApiKey(options.societe);
    if (localKey) headers["x-pennylane-api-key"] = localKey;
  }

  const resp = await fetch(url.toString(), {
    method: "GET",
    headers,
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    data?: T;
  };
  if (!resp.ok || payload.success === false) {
    throw new Error(payload.error || `Pennylane bridge HTTP ${resp.status}`);
  }
  return payload.data as T;
}

/** @deprecated Utiliser fetchPennylaneBridge */
export const fetchErpBridge = fetchPennylaneBridge;
