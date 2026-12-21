/** Résolution facture ↔ PDF pour un flux tréso. */

export function matchFacturePourPdf<
  T extends { id: string; pennylaneId?: string; number?: string },
>(
  list: T[],
  societe: string,
  prefix: "ci" | "si",
  raw: string,
  pennylaneOrLocal: string,
  numero?: string,
): T | null {
  // Id du flux d'abord : un `.find` qui OR aussi sur le numéro renvoyait une autre
  // facture du même tiers (ex. EXACO MES-2026001 de mai à la place d'octobre).
  const byId =
    list.find(
      (i) =>
        i.pennylaneId === pennylaneOrLocal ||
        i.id === pennylaneOrLocal ||
        `${prefix}:${societe}:${i.pennylaneId ?? i.id}` === raw,
    ) ?? null;
  if (byId) return byId;
  if (!numero) return null;
  return list.find((i) => i.number === numero) ?? null;
}
