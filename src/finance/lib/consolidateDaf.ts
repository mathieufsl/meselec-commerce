import type { DafStore, DashboardSnapshot } from "@/finance/lib/dafTypes";
import { defaultStore, defaultStoreForCode } from "@/finance/lib/dafTypes";
import { mergeDashboardSnapshots } from "@/finance/data/dashboardTableauDeBordSeed";
import { DAF_SOCIETE_BY_ID } from "@/finance/lib/societes";
import { eliminateIntercoForStore, sumEliminations } from "@/finance/lib/intercoElimination";

function sum(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0);
}

function mergeTrialBalanceByMonth(stores: DafStore[]): DafStore["trialBalanceByMonth"] {
  const out: DafStore["trialBalanceByMonth"] = {};
  for (const store of stores) {
    for (const [month, vals] of Object.entries(store.trialBalanceByMonth ?? {})) {
      const prev = out[month] ?? { produits: 0, charges: 0 };
      out[month] = {
        produits: prev.produits + vals.produits,
        charges: prev.charges + vals.charges,
      };
    }
  }
  return out;
}

function mergeTrialBalanceRowsByMonth(stores: DafStore[]): DafStore["trialBalanceRowsByMonth"] {
  const out: DafStore["trialBalanceRowsByMonth"] = {};
  for (const store of stores) {
    for (const [month, rows] of Object.entries(store.trialBalanceRowsByMonth ?? {})) {
      const bucket = out[month] ?? [];
      const byNumber = new Map(bucket.map((r) => [r.number, r]));
      for (const row of rows) {
        const existing = byNumber.get(row.number);
        if (!existing) {
          byNumber.set(row.number, { ...row });
        } else {
          byNumber.set(row.number, {
            ...existing,
            debits: String(Number(existing.debits) + Number(row.debits)),
            credits: String(Number(existing.credits) + Number(row.credits)),
            balance:
              (existing.balance && row.balance
                ? String(Number(existing.balance) + Number(row.balance))
                : (existing.balance ?? row.balance)) ?? "0",
          });
        }
      }
      out[month] = [...byNumber.values()];
    }
  }
  return out;
}

function prefixId(societeCode: string, id: string): string {
  return `${societeCode}:${id}`;
}

function asArray<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}

function asRecord<T extends Record<string, unknown>>(value: T | undefined | null): T {
  return value && typeof value === "object" ? value : ({} as T);
}

export function consolidateDafStores(
  stores: Array<{ societeId: string; store: DafStore }>,
): DafStore {
  if (stores.length === 0) return defaultStore();
  if (stores.length === 1) return stores[0]!.store;

  const relations =
    stores.map((s) => s.store.intercoRelations).find((r) => r?.length) ??
    stores[0]!.store.intercoRelations ??
    [];

  const cleaned = stores.map(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? "MESELEC";
    const { store: next, elimination } = eliminateIntercoForStore(store, code, relations);
    return { societeId, store: next, elimination };
  });
  const intercoElimination = sumEliminations(cleaned.map((c) => c.elimination));

  const result = consolidateDafStoresRaw(
    cleaned.map(({ societeId, store }) => ({ societeId, store })),
  );
  return {
    ...result,
    intercoRelations: relations,
    intercoEliminationSummary: intercoElimination,
  };
}

function consolidateDafStoresRaw(stores: Array<{ societeId: string; store: DafStore }>): DafStore {
  const base = stores[0]!.store;

  const clientKpis = stores.reduce(
    (acc, { store }) => ({
      aVenir: acc.aVenir + (store.clientKpis?.aVenir ?? 0),
      garantie: acc.garantie + (store.clientKpis?.garantie ?? 0),
      enRetard: acc.enRetard + (store.clientKpis?.enRetard ?? 0),
    }),
    { aVenir: 0, garantie: 0, enRetard: 0 },
  );

  const socialDebt = stores.flatMap(({ store }) => store.socialDebt ?? []);
  const socialDisbursements = stores.flatMap(({ store }) => store.socialDisbursements ?? []);

  const clientInvoices = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.clientInvoices).map((inv) => ({
      ...inv,
      id: prefixId(code, inv.id),
      pennylaneId: inv.pennylaneId ?? inv.id,
      societeCode: code,
      client: inv.client ? `${inv.client} (${code})` : code,
    }));
  });

  const supplierInvoices = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.supplierInvoices).map((inv) => ({
      ...inv,
      id: prefixId(code, inv.id),
      pennylaneId: inv.pennylaneId ?? inv.id,
      societeCode: code,
      supplier: inv.supplier ? `${inv.supplier} (${code})` : code,
    }));
  });

  const payrollLines = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.payrollLines).map((line) => ({
      ...line,
      id: prefixId(code, line.id),
      sector: line.sector ? `${line.sector} · ${code}` : code,
    }));
  });

  const clientTerms = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.clientTerms).map((t) => ({
      ...t,
      id: prefixId(code, t.id),
      clientName: `${t.clientName} (${code})`,
    }));
  });

  const recurringPayments = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.recurringPayments).map((p) => ({
      ...p,
      id: prefixId(code, p.id),
      providerName: `${p.providerName} (${code})`,
    }));
  });

  const ccaForecast = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.ccaForecast).map((c) => ({
      ...c,
      id: prefixId(code, c.id),
      accountLabel: `${c.accountLabel} (${code})`,
    }));
  });

  const forecastOpex = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.forecastOpex).map((o) => ({
      ...o,
      id: prefixId(code, o.id),
      accountLabel: `${o.accountLabel} (${code})`,
    }));
  });

  const costKillingLevers = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.costKillingLevers).map((l) => ({
      ...l,
      id: prefixId(code, l.id),
      leverName: `${l.leverName} (${code})`,
    }));
  });

  const pnlBudgetLines = stores.flatMap(({ societeId, store }) => {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    return asArray(store.pnlBudgetLines).map((l) => ({
      ...l,
      id: prefixId(code, l.id),
      accountLabel: `${l.accountLabel} (${code})`,
    }));
  });

  const frozenByMonth = new Map<string, number>();
  for (const { store } of stores) {
    for (const ref of asArray(store.tresoFrozenRef)) {
      frozenByMonth.set(ref.monthKey, (frozenByMonth.get(ref.monthKey) ?? 0) + ref.amount);
    }
  }
  const mergedFrozenRef = [...frozenByMonth.entries()].map(([monthKey, amount]) => ({
    monthKey,
    amount,
  }));

  const pnlForecastOverrides: DafStore["pnlForecastOverrides"] = {};
  const pnlCustomLines: DafStore["pnlCustomLines"] = [];
  for (const { societeId, store } of stores) {
    const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
    for (const [lineId, months] of Object.entries(asRecord(store.pnlForecastOverrides))) {
      pnlForecastOverrides[prefixId(code, lineId)] = months;
    }
    for (const line of store.pnlCustomLines ?? []) {
      pnlCustomLines.push({
        ...line,
        id: prefixId(code, line.id),
      });
    }
  }

  const lastSyncAt = stores
    .map(({ store }) => store.lastSyncAt)
    .filter(Boolean)
    .sort()
    .reverse()[0];

  const dashboardSnapshot = mergeDashboardSnapshots(
    stores.map(({ store }) => store.dashboardSnapshot).filter(Boolean) as DashboardSnapshot[],
  );

  return {
    settings: base.settings,
    payrollAssumptions: base.payrollAssumptions,
    clientTerms,
    recurringPayments,
    payrollLines,
    ccaForecast,
    forecastOpex,
    costKillingLevers,
    pnlBudgetLines,
    pnlForecastOverrides,
    pnlCustomLines,
    tresoFrozenRef: mergedFrozenRef,
    tresoOpeningBalance: sum(stores.map(({ store }) => store.tresoOpeningBalance)),
    tresoOpeningUsePennylane: stores.every(({ store }) => store.tresoOpeningUsePennylane !== false),
    clientKpis,
    clientInvoices,
    supplierInvoices,
    socialDisbursements,
    socialDebt,
    socialDebtDateLabel: base.socialDebtDateLabel,
    bankBalance: sum(stores.map(({ store }) => store.bankBalance)),
    bankRefreshedAt: lastSyncAt ?? "",
    bankTransactions: stores.flatMap(({ store }) => store.bankTransactions ?? []),
    projectedCaSnapshot: stores.map(({ store }) => store.projectedCaSnapshot).find(Boolean) ?? null,
    trialBalanceByMonth: mergeTrialBalanceByMonth(stores.map((s) => s.store)),
    trialBalanceRowsByMonth: mergeTrialBalanceRowsByMonth(stores.map((s) => s.store)),
    dashboardSnapshot,
    bfrHistory: stores.flatMap(({ store }) => store.bfrHistory ?? []),
    intercoRelations: base.intercoRelations ?? [],
    lastSyncAt: lastSyncAt ?? "",
    clientInvoiceOverrides: Object.fromEntries(
      stores.flatMap(({ societeId, store }) => {
        const code = DAF_SOCIETE_BY_ID[societeId]?.code ?? societeId;
        return Object.entries(store.clientInvoiceOverrides ?? {}).map(([id, ov]) => [
          id.includes(":") ? id : `${code}:${id}`,
          ov,
        ]);
      }),
    ),
    confirmedPatternIds: [
      ...new Set(stores.flatMap(({ store }) => store.confirmedPatternIds ?? [])),
    ],
    ignoredPatternIds: [...new Set(stores.flatMap(({ store }) => store.ignoredPatternIds ?? []))],
    socialEngineMode: base.socialEngineMode ?? "auto",
  };
}
