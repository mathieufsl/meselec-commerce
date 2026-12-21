import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildEntiteFlux,
  buildTresoContext,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";

function entite(patch: Partial<EntiteInput> = {}): EntiteInput {
  return {
    code: "TEST",
    store: defaultStoreForCode("TEST"),
    reglages: DEFAULT_TRESO_REGLAGES,
    manuels: [],
    ajustements: {},
    ...patch,
  };
}

function chargesDuMois(flux: ReturnType<typeof buildEntiteFlux>, mk: string) {
  return flux.filter(
    (f) =>
      f.source === "social" &&
      f.categorie === "charges_sociales" &&
      f.id.includes(`@${mk}`),
  );
}

export const tests = {
  "charges émises par organisme, jamais par salarié"() {
    const store = defaultStoreForCode("MESELEC");
    const e = entite({ code: "MESELEC", store });
    const flux = buildEntiteFlux(e, buildTresoContext(TODAY));
    const charges = flux.filter(
      (f) => f.source === "social" && f.categorie === "charges_sociales",
    );
    assert.ok(charges.length > 0, "au moins une charge");
    for (const f of charges) {
      assert.ok(
        /:(urssaf|mutuelle|retraite|cibtp)@/.test(f.id),
        `id organisme attendu, reçu ${f.id}`,
      );
      assert.ok(
        !f.libelle.includes(",") || /URSSAF|PRO BTP|CIBTP|Mutuelle/i.test(f.tiers ?? f.libelle),
        `libellé collectif, reçu ${f.libelle}`,
      );
    }
    // Aucun flux nommé comme un salarié Suivi.
    const noms = new Set(store.payrollLines.map((l) => l.fullName.split(" ").pop()!.toUpperCase()));
    for (const f of charges) {
      const last = (f.tiers ?? f.libelle).split(/[\s,]/)[0]!.toUpperCase();
      assert.ok(!noms.has(last) || /URSSAF|PRO|CIBTP|MUTUELLE/.test(last), f.libelle);
    }
  },

  "plusieurs organismes distincts pour un même mois de cotisation"() {
    const store = {
      ...defaultStoreForCode("TEST"),
      payrollLines: [
        {
          id: "a",
          fullName: "Alice Test",
          category: "Junior",
          sector: "EP",
          status: "Actif",
          netMonthly: 2000,
          active: true,
        },
      ],
      payrollAssumptions: {
        ...defaultStoreForCode("TEST").payrollAssumptions,
        urssafRate: 0.25,
        mutuelleRate: 0.05,
        retraiteRate: 0.1,
        cibtpRate: 0.2,
      },
      socialDisbursements: [],
      socialEngineMode: "rates" as const,
    };
    const e = entite({ store });
    const flux = buildEntiteFlux(e, buildTresoContext(TODAY));
    // Cotisations d'octobre payées le 15/11.
    const oct = chargesDuMois(flux, "2026-10");
    const keys = oct.map((f) => f.id.split(":charges:")[1]!.split("@")[0]!).sort();
    assert.deepEqual(keys, ["cibtp", "mutuelle", "retraite", "urssaf"]);
    procheDe(
      oct.reduce((s, f) => s + f.montant, 0),
      2000 * (0.25 + 0.05 + 0.1 + 0.2),
      "total charges",
    );
  },

  "montant DSN saisi remplace l'estimation"() {
    const store = {
      ...defaultStoreForCode("TEST"),
      payrollLines: [
        {
          id: "a",
          fullName: "Alice Test",
          category: "Junior",
          sector: "EP",
          status: "Actif",
          netMonthly: 2000,
          active: true,
        },
      ],
      payrollAssumptions: {
        ...defaultStoreForCode("TEST").payrollAssumptions,
        urssafRate: 0.25,
        mutuelleRate: 0,
        retraiteRate: 0,
        cibtpRate: 0,
      },
      socialDisbursements: [],
      socialEngineMode: "rates" as const,
    };
    const id = "soc:TEST:charges:urssaf@2026-10";
    const e = entite({
      store,
      ajustements: {
        [id]: { refId: id, societeCode: "TEST", montant: 12_345 },
      },
    });
    const flux = buildEntiteFlux(e, buildTresoContext(TODAY));
    const urssaf = flux.find((f) => f.id === id);
    assert.ok(urssaf, "flux URSSAF");
    procheDe(urssaf!.montant, 12_345, "montant saisi");
    procheDe(urssaf!.montantOrigine ?? 0, 500, "estimation d'origine");
  },
};
