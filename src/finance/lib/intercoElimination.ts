import type { ClientInvoice, DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import type { IntercoElimination, IntercoRelation } from "@/finance/lib/intercoDefaults";

export type { IntercoElimination, IntercoRelation } from "@/finance/lib/intercoDefaults";
export { defaultIntercoRelations } from "@/finance/lib/intercoDefaults";

function namesFromRelations(relations: IntercoRelation[], code: string): Set<string> {
  const out = new Set<string>();
  for (const r of relations) {
    if (r.fromCode === code || r.toCode === code) {
      for (const n of r.matchNames) out.add(n.trim().toLowerCase());
      out.add(r.fromCode.toLowerCase());
      out.add(r.toCode.toLowerCase());
      if (r.fromCode === "MESELEC" || r.toCode === "MESELEC") out.add("meselec");
      if (r.fromCode === "MESTP" || r.toCode === "MESTP") out.add("mestp");
      if (r.fromCode === "MESTERTIAIRE" || r.toCode === "MESTERTIAIRE") out.add("mestertiaire");
    }
  }
  return out;
}

function matchesName(value: string | undefined, names: Set<string>): boolean {
  const v = (value || "").trim().toLowerCase();
  if (!v) return false;
  for (const n of names) {
    if (!n) continue;
    if (v.includes(n) || n.includes(v)) return true;
  }
  return false;
}

function openAmountClient(inv: ClientInvoice): number {
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

function openAmountSupplier(inv: SupplierInvoice): number {
  return Math.max(0, inv.amountTtc ?? inv.amountHt ?? 0);
}

export function eliminateIntercoForStore(
  store: DafStore,
  societeCode: string,
  relations: IntercoRelation[],
): { store: DafStore; elimination: IntercoElimination } {
  if (!relations.length) {
    return {
      store,
      elimination: { eliminatedCa: 0, eliminatedCharges: 0, clientCount: 0, supplierCount: 0 },
    };
  }
  const names = namesFromRelations(relations, societeCode);
  let eliminatedCa = 0;
  let eliminatedCharges = 0;
  let clientCount = 0;
  let supplierCount = 0;

  const clientInvoices = store.clientInvoices.filter((inv) => {
    if (matchesName(inv.client, names)) {
      eliminatedCa += openAmountClient(inv);
      clientCount += 1;
      return false;
    }
    return true;
  });
  const supplierInvoices = store.supplierInvoices.filter((inv) => {
    if (matchesName(inv.supplier, names) || matchesName(inv.label, names)) {
      eliminatedCharges += openAmountSupplier(inv);
      supplierCount += 1;
      return false;
    }
    return true;
  });

  return {
    store: { ...store, clientInvoices, supplierInvoices },
    elimination: { eliminatedCa, eliminatedCharges, clientCount, supplierCount },
  };
}

export function sumEliminations(items: IntercoElimination[]): IntercoElimination {
  return items.reduce(
    (acc, e) => ({
      eliminatedCa: acc.eliminatedCa + e.eliminatedCa,
      eliminatedCharges: acc.eliminatedCharges + e.eliminatedCharges,
      clientCount: acc.clientCount + e.clientCount,
      supplierCount: acc.supplierCount + e.supplierCount,
    }),
    { eliminatedCa: 0, eliminatedCharges: 0, clientCount: 0, supplierCount: 0 },
  );
}
