import type { ClientInvoice } from "@/finance/lib/dafTypes";
import { mapPennylaneClientInvoices } from "@/finance/lib/pennylaneMap";
import { kpisRecouvrement, montantDehors, vueRecouvrement } from "@/finance/lib/recouvrement";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert } from "./assert";

function inv(partial: Partial<ClientInvoice> & Pick<ClientInvoice, "id">): ClientInvoice {
  return {
    client: "ACME",
    number: "F-1",
    date: "2026-01-01",
    amountTtc: 10_000,
    ...partial,
  };
}

const reglages = {
  ...DEFAULT_TRESO_REGLAGES,
  affacturageQuotite: 0.8,
  affacturageDelaiJours: 0,
  affacturageLiberationJours: 60,
  affacturageVersement: "echeance" as const,
  clientsAffactures: {},
};

export const tests = {
  "banque échue → en_retard_client (relancer client)"() {
    const v = vueRecouvrement(
      inv({
        id: "1",
        dueDate: "2026-01-01",
        status: "en_retard",
        remainingAmountTtc: 10_000,
      }),
      { today: "2026-02-01", forceMode: "banque", reglages },
    );
    assert.equal(v.mode, "banque");
    assert.equal(v.statut, "en_retard_client");
    assert.equal(v.relancer, "client");
    assert.equal(v.aEncaisserNous, 10_000);
    assert.equal(montantDehors(v), 10_000);
  },

  "factor partiel Pennylane → retenue seulement, pas retard client"() {
    const v = vueRecouvrement(
      inv({
        id: "2",
        dueDate: "2026-01-01",
        status: "paye_partiel",
        amountTtc: 10_000,
        remainingAmountTtc: 2_000,
      }),
      { today: "2026-02-01", forceMode: "factor", reglages },
    );
    assert.equal(v.mode, "factor");
    assert.notEqual(v.statut, "en_retard_client");
    assert.equal(v.relancer, "factor");
    assert.equal(v.aEncaisserNous, 2_000);
    assert.equal(v.dejaEncaisse, 8_000);
    assert.equal(montantDehors(v), 2_000);
  },

  "override avance factor reçue → dehors = retenue 20 %"() {
    const v = vueRecouvrement(
      inv({
        id: "2b",
        dueDate: "2026-01-01",
        status: "en_retard",
        amountTtc: 10_000,
        remainingAmountTtc: 10_000,
      }),
      { today: "2026-02-01", forceMode: "factor", avanceFactorRecue: true, reglages },
    );
    assert.equal(v.aEncaisserNous, 2_000);
    assert.equal(v.dejaEncaisse, 8_000);
    assert.equal(montantDehors(v), 2_000);
    assert.ok(v.avanceFactorRecue);
  },

  "forceMode banque ignore factored"() {
    const v = vueRecouvrement(
      inv({
        id: "3",
        dueDate: "2026-01-01",
        status: "en_retard",
        remainingAmountTtc: 5_000,
        factored: true,
      }),
      { today: "2026-02-01", forceMode: "banque", reglages },
    );
    assert.equal(v.mode, "banque");
    assert.equal(v.statut, "en_retard_client");
  },

  "clientsAffactures → mode factor (ex. EDF modèle factor)"() {
    const v = vueRecouvrement(
      inv({
        id: "edf",
        client: "EDF business services",
        dueDate: "2026-11-30",
        status: "a_venir",
        remainingAmountTtc: 27_768.12,
        amountTtc: 27_768.12,
      }),
      {
        today: "2026-11-03",
        reglages: {
          ...reglages,
          clientsAffactures: { "EDF business services": true },
        },
      },
    );
    assert.equal(v.mode, "factor");
    assert.equal(v.statut, "a_deposer_factor");
    assert.ok(v.dateLiberationEstimee);
  },

  "dépôt factor validé → avance à J+délai, plus d'alerte à déposer"() {
    const v = vueRecouvrement(
      inv({
        id: "edf-depot",
        client: "EDF business services",
        dueDate: "2026-11-30",
        status: "a_venir",
        remainingAmountTtc: 10_000,
        amountTtc: 10_000,
      }),
      {
        today: "2026-11-03",
        forceMode: "factor",
        depotFactorLe: "2026-11-03",
        reglages: { ...reglages, affacturageDelaiJours: 2 },
      },
    );
    assert.equal(v.statut, "a_venir");
    assert.equal(v.depotFactorLe, "2026-11-03");
    assert.equal(v.dateAvanceEstimee, "2026-11-05");
  },

  "soldée si reste nul"() {
    const v = vueRecouvrement(inv({ id: "4", status: "paye", remainingAmountTtc: 0 }), {
      today: "2026-02-01",
      forceMode: "banque",
      reglages,
    });
    assert.equal(v.statut, "soldee");
    assert.equal(v.aEncaisserNous, 0);
    assert.equal(montantDehors(v), 0);
  },

  "à venir exclu du dehors"() {
    const v = vueRecouvrement(
      inv({
        id: "5",
        status: "a_venir",
        dueDate: "2026-12-01",
        remainingAmountTtc: 50_000,
      }),
      { today: "2026-11-03", forceMode: "banque", reglages },
    );
    assert.equal(v.statut, "a_venir");
    assert.equal(montantDehors(v), 0);
  },

  "dehors = retard + retenue, hors à venir"() {
    const retard = vueRecouvrement(
      inv({
        id: "r",
        status: "en_retard",
        dueDate: "2026-01-01",
        amountTtc: 80_000,
        remainingAmountTtc: 80_000,
      }),
      { today: "2026-11-03", forceMode: "banque", reglages },
    );
    const garantie = vueRecouvrement(
      inv({
        id: "g",
        status: "paye_partiel",
        amountTtc: 10_000,
        remainingAmountTtc: 2_000,
      }),
      { today: "2026-11-03", forceMode: "factor", reglages },
    );
    const aVenir = vueRecouvrement(
      inv({
        id: "v",
        status: "a_venir",
        amountTtc: 50_000,
        remainingAmountTtc: 50_000,
        dueDate: "2026-12-01",
      }),
      { today: "2026-11-03", forceMode: "banque", reglages },
    );
    const k = kpisRecouvrement([retard, garantie, aVenir]);
    assert.equal(k.dehors, 82_000);
    assert.equal(k.aVenir, 50_000);
  },

  "clientAffactures via forceMode factor sans Excel"() {
    const v = vueRecouvrement(
      inv({
        id: "6",
        client: "INEO",
        dueDate: "2026-01-01",
        status: "en_retard",
        remainingAmountTtc: 2_000,
        amountTtc: 10_000,
      }),
      {
        today: "2026-02-01",
        forceMode: "factor",
        reglages: { ...reglages, clientsAffactures: { INEO: true } },
      },
    );
    assert.equal(v.mode, "factor");
    assert.equal(v.aEncaisserNous, 2_000);
  },

  "mapPennylane : customer_invoice_template.id → invoiceTemplateId"() {
    const { clientInvoices } = mapPennylaneClientInvoices({
      invoices: [
        {
          id: 1,
          invoice_number: "F20261030316",
          status: "upcoming",
          amount: 100,
          customer_invoice_template: { id: 714536 },
        },
      ],
    });
    assert.equal(clientInvoices[0]!.invoiceTemplateId, 714536);
  },

  "modèle facture Pennylane 714536 → factor (ex. F20261030316)"() {
    const factor = vueRecouvrement(
      inv({
        id: "316",
        number: "F20261030316",
        client: "BENTIN SAS",
        dueDate: "2026-12-01",
        status: "a_venir",
        amountTtc: 47_640,
        remainingAmountTtc: 47_640,
        invoiceTemplateId: 714536,
      }),
      { today: "2026-11-03", reglages },
    );
    const banque = vueRecouvrement(
      inv({
        id: "310",
        number: "F20261027310",
        client: "ERI - TERTIAIRE",
        dueDate: "2026-12-01",
        status: "a_venir",
        amountTtc: 1_060,
        remainingAmountTtc: 1_060,
        invoiceTemplateId: 242372,
      }),
      { today: "2026-11-03", reglages },
    );
    assert.equal(factor.mode, "factor");
    assert.equal(banque.mode, "banque");
  },

  "paye_partiel reste ≈20 % → factor sans forceMode ni clientsAffactures"() {
    const v = vueRecouvrement(
      inv({
        id: "heur",
        client: "CLIENT INCONNU",
        dueDate: "2026-01-01",
        status: "paye_partiel",
        amountTtc: 10_000,
        remainingAmountTtc: 2_000,
      }),
      { today: "2026-02-01", reglages },
    );
    assert.equal(v.mode, "factor");
    assert.equal(v.relancer, "factor");
    assert.notEqual(v.statut, "en_retard_client");
    assert.equal(v.aEncaisserNous, 2_000);
  },

  "KPI retenueFactor inclut partiel_factor"() {
    const partiel = vueRecouvrement(
      inv({
        id: "p",
        status: "paye_partiel",
        amountTtc: 10_000,
        remainingAmountTtc: 2_000,
        dueDate: "2026-01-01",
      }),
      { today: "2026-02-01", forceMode: "factor", reglages },
    );
    const k = kpisRecouvrement([partiel]);
    assert.equal(k.retenueFactor, 2_000);
    assert.equal(k.nbRetenueFactor, 1);
  },
};
