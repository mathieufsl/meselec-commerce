import { defaultStoreForCode, type SupplierInvoice } from "@/finance/lib/dafTypes";
import { buildTresoContext, buildTresoModel, type EntiteInput } from "@/finance/lib/treso/engine";
import { etatPaiementsFournisseurs } from "@/finance/lib/treso/paiementsPrepares";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert } from "./assert";

const TODAY = "2026-11-03";
const facture = (id: string, supplier: string, ttc: number, date: string, due: string) =>
  ({
    id,
    pennylaneId: id,
    supplier,
    number: id,
    amountTtc: ttc,
    remainingAmountTtc: 0,
    paymentStatus: "fully_paid",
    date,
    dueDate: due,
  }) as SupplierInvoice;

function store() {
  return {
    ...defaultStoreForCode("TEST"),
    supplierInvoices: [
      facture("cne", "CENTRALE NANTES ETUDES", 840, "2026-09-04", "2026-10-04"),
      facture("cne-old", "CENTRALE NANTES ETUDES", 360, "2026-07-20", "2026-08-15"),
      facture("son1", "SONEPAR FRANCE", 5000, "2026-08-10", "2026-09-10"),
      facture("son2", "SONEPAR FRANCE", 4765.68, "2026-08-12", "2026-09-12"),
      facture("cisse", "CISSE LAGANE 1", 3990, "2026-11-01", "2026-11-01"),
      facture("cb", "CARTE BLEUE", 450, "2026-10-01", "2026-10-01"),
      facture("resto", "VENISE PIZZA", 36.4, "2026-10-26", "2026-10-26"),
      facture("esso", "STATION ESSO", 120, "2026-10-19", "2026-10-19"),
    ],
    bankTransactions: [
      {
        id: "1",
        date: "2026-08-03",
        amount: -360,
        label: "ASSOCIATION CENTRALE NANTES ETUDES - 202603",
      },
      { id: "2", date: "2026-08-21", amount: -9765.68, label: "Virement pour SONEPAR" },
      { id: "3", date: "2026-10-19", amount: -3990, label: "Virement pour CISSE LAGANE" },
    ],
  };
}

export const tests = {
  "virement exact ou groupé : réglée ; sans débit : paiement préparé"() {
    const { prepares, regles } = etatPaiementsFournisseurs(store(), TODAY);
    assert.deepEqual(prepares.map((i) => i.id).sort(), ["cisse", "cne"]);
    assert.equal(regles.get("cne-old")?.date, "2026-08-03");
    assert.equal(regles.get("son1")?.date, "2026-08-21");
    assert.equal(regles.get("son2")?.date, "2026-08-21");
  },
  "un virement antérieur à la facture ne la règle pas"() {
    // Le virement CISSE du 19/10 précède la facture du 01/11 : il payait la précédente.
    const { prepares } = etatPaiementsFournisseurs(store(), TODAY);
    assert.ok(prepares.some((i) => i.id === "cisse"));
  },
  "paiement préparé gardé au prévisionnel, dès demain s'il est échu"() {
    const e: EntiteInput = {
      code: "TEST",
      store: store(),
      reglages: DEFAULT_TRESO_REGLAGES,
      manuels: [],
      ajustements: {},
    };
    const flux = buildTresoModel([e], buildTresoContext(TODAY)).baseFlux.filter(
      (f) => f.paiementPrepare,
    );
    assert.deepEqual(flux.map((f) => f.id).sort(), ["si:TEST:cisse", "si:TEST:cne"]);
    assert.ok(flux.every((f) => f.date === "2026-11-04"));
  },
  "fully_paid + reste TTC sale : une seule fois (paiement préparé, pas en double)"() {
    const st = {
      ...defaultStoreForCode("TEST"),
      supplierInvoices: [
        {
          id: "delta",
          pennylaneId: "delta",
          supplier: "DELTA SERVICES",
          number: "F-1",
          amountTtc: 1900,
          // Sync partielle : payée côté payment_status mais reste / status encore ouverts.
          remainingAmountTtc: 1900,
          paymentStatus: "fully_paid",
          status: "to_be_paid",
          date: "2026-10-15",
          dueDate: "2026-11-01",
        } as SupplierInvoice,
      ],
      bankTransactions: [],
    };
    const e: EntiteInput = {
      code: "TEST",
      store: st,
      reglages: DEFAULT_TRESO_REGLAGES,
      manuels: [],
      ajustements: {},
    };
    const flux = buildTresoModel([e], buildTresoContext(TODAY)).baseFlux.filter(
      (f) => f.source === "facture_fournisseur" && f.tiers?.includes("DELTA"),
    );
    assert.equal(flux.length, 1);
    assert.equal(flux[0]?.paiementPrepare, true);
    assert.equal(flux[0]?.date, "2026-11-04");
  },
  "facture encore ouverte mais débitée : retirée du prévisionnel (EXACO)"() {
    const st = {
      ...defaultStoreForCode("TEST"),
      supplierInvoices: [
        {
          id: "exaco-oct",
          pennylaneId: "exaco-oct",
          supplier: "EXACO ET ASSOCIES",
          number: "MES-2026001",
          amountTtc: 2400,
          remainingAmountTtc: 2400,
          paymentStatus: "to_be_paid",
          status: "to_be_paid",
          date: "2026-10-07",
          dueDate: "2026-11-06",
        } as SupplierInvoice,
      ],
      bankTransactions: [
        {
          id: "vir",
          date: "2026-10-20",
          amount: -2400,
          label: "MES2026001 EXACO ET ASSOCIES MESELEC",
        },
      ],
    };
    const { prepares, regles } = etatPaiementsFournisseurs(st, TODAY);
    assert.equal(prepares.length, 0);
    assert.equal(regles.get("exaco-oct")?.date, "2026-10-20");

    const e: EntiteInput = {
      code: "TEST",
      store: st,
      reglages: DEFAULT_TRESO_REGLAGES,
      manuels: [],
      ajustements: {},
    };
    const flux = buildTresoModel([e], buildTresoContext(TODAY)).baseFlux.filter(
      (f) => f.source === "facture_fournisseur" && f.tiers?.includes("EXACO"),
    );
    assert.equal(flux.length, 0);
  },
};
