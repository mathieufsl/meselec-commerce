import type { SupplierInvoice } from "@/finance/lib/dafTypes";
import { buildFournisseurFiches, kpisFournisseurs } from "@/finance/lib/fournisseurs";
import { assert } from "./assert";

function inv(partial: Partial<SupplierInvoice> & { id: string }): SupplierInvoice {
  return partial as SupplierInvoice;
}

export const tests = {
  "agrège par fournisseur et impute les avoirs"() {
    const fiches = buildFournisseurFiches(
      [
        inv({
          id: "1",
          supplier: "ACME",
          supplierId: "s1",
          amountTtc: 1000,
          remainingAmountTtc: 1000,
          status: "to_be_paid",
          dueDate: "2026-10-01",
          date: "2026-09-01",
        }),
        inv({
          id: "2",
          supplier: "ACME",
          supplierId: "s1",
          amountTtc: 500,
          remainingAmountTtc: 500,
          status: "to_be_paid",
          dueDate: "2026-11-15",
          date: "2026-10-01",
        }),
        inv({
          id: "3",
          supplier: "ACME",
          supplierId: "s1",
          amountTtc: -200,
          remainingAmountTtc: -200,
          creditNote: true,
          status: "to_be_paid",
          dueDate: "2026-10-05",
          date: "2026-10-02",
        }),
        inv({
          id: "4",
          supplier: "BETA",
          supplierId: "s2",
          amountTtc: 300,
          remainingAmountTtc: 0,
          status: "paid",
          date: "2026-08-01",
        }),
      ],
      "2026-11-03",
    );

    assert.equal(fiches.length, 2);
    const acme = fiches.find((f) => f.name === "ACME")!;
    assert.equal(acme.aPayer, 1300);
    assert.equal(acme.openCount, 2);
    assert.equal(acme.enRetard, 800);
    assert.equal(acme.lateCount, 1);

    const beta = fiches.find((f) => f.name === "BETA")!;
    assert.equal(beta.aPayer, 0);
    assert.equal(beta.paidCount, 1);

    const kpis = kpisFournisseurs(fiches);
    assert.equal(kpis.aPayer, 1300);
    assert.equal(kpis.nbFournisseursOuverts, 1);
    assert.equal(kpis.nbEnRetard, 1);
  },

  "ignore les archivées dans le solde"() {
    const fiches = buildFournisseurFiches(
      [
        inv({
          id: "1",
          supplier: "ACME",
          amountTtc: 900,
          remainingAmountTtc: 900,
          status: "archived",
          archived: true,
        }),
        inv({
          id: "2",
          supplier: "ACME",
          amountTtc: 100,
          remainingAmountTtc: 100,
          status: "to_be_paid",
          dueDate: "2026-12-01",
        }),
      ],
      "2026-11-03",
    );
    assert.equal(fiches[0]!.aPayer, 100);
    assert.equal(fiches[0]!.totalCount, 2);
  },
};
