import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildTresoContext,
  buildTresoModel,
  detailReserve,
  estVirementReserve,
  soldeReserve,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { controleReserve } from "@/finance/lib/treso/fiabilite";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";
const reserve = { nom: "Boultame Holding", solde: 1200, soldeDate: "2026-11-02" };

function entite(): EntiteInput {
  return {
    code: "TEST",
    store: {
      ...defaultStoreForCode("TEST"),
      bankBalance: 13444,
      bankTransactions: [
        {
          id: "1",
          date: "2026-11-02",
          amount: 5000,
          label: "BOULTAME HOLDING - Virement pour MESELEC SW",
        },
        { id: "2", date: "2026-11-03", amount: -3440, label: "Virement pour BOULTAME HOLDING" },
        {
          id: "3",
          date: "2026-11-03",
          amount: 400,
          label: "BOULTAME HOLDING - Virement pour MESELEC SW",
        },
        { id: "4", date: "2026-11-03", amount: -2500, label: "Virement pour BOULTAME RIDA" },
        { id: "5", date: "2026-11-03", amount: -94.63, label: "ALD EQUIPEMENT" },
      ],
    },
    reglages: { ...DEFAULT_TRESO_REGLAGES, reserve },
    manuels: [],
    ajustements: {},
  };
}

export const tests = {
  "reconnaît la holding, pas les autres Boultame"() {
    assert.ok(estVirementReserve(reserve, "VIR INST BOULTAME HOLDING SW 2629658I10004724"));
    assert.ok(estVirementReserve(reserve, "Virement pour BOULTAME HOLDING"));
    assert.ok(!estVirementReserve(reserve, "Virement pour BOULTAME RIDA"));
    assert.ok(!estVirementReserve(reserve, "Virement pour BOULTAME INVESTMENT EAUBONNE"));
    assert.ok(!estVirementReserve(null, "Virement pour BOULTAME HOLDING"));
  },
  "solde de réserve : solde saisi + mises à l'abri − réinjections après la date"() {
    // Le 02/11 est déjà dans le solde saisi ; le 03/11 : +3 440 parti, −400 revenu.
    procheDe(soldeReserve(entite(), TODAY), 1200 + 3440 - 400, "réserve");
    const d = detailReserve(entite(), TODAY)!;
    procheDe(d.soldeSaisi, 1200, "saisi");
    procheDe(d.partis, 3440, "partis");
    procheDe(d.revenus, 400, "revenus");
    assert.equal(d.mouvements.length, 2);
  },
  "virements internes hors flux, réserve ajoutée au solde"() {
    const ctx = buildTresoContext(TODAY);
    const model = buildTresoModel([entite()], ctx);
    const banque = model.baseFlux.filter((f) => f.source === "banque");
    assert.deepEqual(banque.map((f) => f.libelle).sort(), [
      "ALD EQUIPEMENT",
      "Virement pour BOULTAME RIDA",
    ]);
    procheDe(model.reserve, 4240, "réserve");
    procheDe(model.ouverture, 13444 + 4240, "ouverture");
  },
  "réserve négative : critique"() {
    const e = entite();
    e.reglages = { ...e.reglages, reserve: { ...reserve, solde: -5000 } };
    assert.equal(controleReserve(e, TODAY)?.niveau, "critique");
    assert.equal(controleReserve(entite(), TODAY)?.niveau, "ok");
  },
};
