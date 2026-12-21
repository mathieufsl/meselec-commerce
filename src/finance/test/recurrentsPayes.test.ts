import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildTresoContext,
  buildTresoModel,
  recurrentDejaPayeEnBanque,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert } from "./assert";

const TODAY = "2026-11-27";

const loyer = {
  id: "sci-reft",
  accountNumber: "613210000",
  accountLabel: "Locations immobilières",
  providerName: "SCI REFT",
  periodicity: "mensuel" as const,
  amountHt: 2732.77,
  amountTva: 546.55,
  amountTtc: 3279.32,
  active: true,
};

function entite(opts?: {
  bankDate?: string;
  bankAmount?: number;
  decale?: boolean;
}): EntiteInput {
  const mk = "2026-11";
  const recId = `rec:TEST:${loyer.id}@${mk}`;
  return {
    code: "TEST",
    store: {
      ...defaultStoreForCode("TEST"),
      bankBalance: 70,
      recurringPayments: [loyer],
      bankTransactions: [
        {
          id: "loy-nov",
          date: opts?.bankDate ?? "2026-11-19",
          amount: opts?.bankAmount ?? -3279.32,
          label: "Loyer Novembre en pour SCI REFT",
        },
      ],
    },
    reglages: { ...DEFAULT_TRESO_REGLAGES },
    manuels: [],
    ajustements: opts?.decale
      ? { [recId]: { refId: recId, societeCode: "TEST", date: TODAY } }
      : {},
  };
}

export const tests = {
  "détecte le loyer SCI REFT déjà débité en banque"() {
    const used = new Set<string>();
    assert.equal(
      recurrentDejaPayeEnBanque(
        loyer,
        "2026-11",
        entite().store.bankTransactions,
        used,
      ),
      true,
    );
    assert.equal(used.has("loy-nov"), true);
  },

  "tolère un écart de montant estimation vs facture"() {
    const used = new Set<string>();
    assert.equal(
      recurrentDejaPayeEnBanque(
        { ...loyer, amountTtc: 3100 },
        "2026-11",
        entite().store.bankTransactions,
        used,
      ),
      true,
    );
  },

  "loyer payé + décalé : plus dans le prévisionnel du mois"() {
    const ctx = buildTresoContext(TODAY);
    const model = buildTresoModel([entite({ decale: true })], ctx);
    const nov = model.baseFlux.filter(
      (f) => f.source === "recurrent" && f.id.includes("@2026-11"),
    );
    assert.equal(nov.length, 0, `novembre encore prévu : ${nov.map((f) => f.id).join(", ")}`);
    assert.ok(
      model.baseFlux.some((f) => f.source === "banque" && /sci\s*reft/i.test(f.libelle)),
      "le débit banque reste visible",
    );
  },

  "décembre non payé : toujours prévu"() {
    const ctx = buildTresoContext(TODAY);
    const model = buildTresoModel([entite()], ctx);
    const dec = model.baseFlux.filter(
      (f) =>
        f.source === "recurrent" &&
        /sci\s*reft/i.test(f.libelle) &&
        f.date.startsWith("2026-12"),
    );
    assert.ok(dec.length >= 1, "décembre doit rester");
  },
};
