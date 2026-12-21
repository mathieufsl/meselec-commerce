import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildTresoContext,
  buildTresoModel,
  echeancierFlux,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { detecterRecurrences } from "@/finance/lib/treso/recurrences";
import { DEFAULT_TRESO_REGLAGES, type Echeancier } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";
const urssaf: Echeancier = {
  id: "u",
  nature: "dette_sociale",
  libelle: "URSSAF",
  sens: "sortie",
  categorie: "charges_sociales",
  montant: 23594,
  nbEcheances: 6,
  premiereDate: "2026-11-15",
  periodiciteMois: 1,
};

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

export const tests = {
  "échéancier : 6 mensualités dont la somme fait le total"() {
    const f = echeancierFlux("TEST", urssaf);
    assert.equal(f.length, 6);
    procheDe(
      f.reduce((s, x) => s + x.montant, 0),
      23594,
      "total",
    );
    assert.deepEqual(
      f.map((x) => x.date),
      ["2026-11-15", "2026-12-15", "2027-01-15", "2027-02-15", "2027-03-15", "2027-04-15"],
    );
    assert.ok(f.every((x) => x.id.startsWith("dette:TEST:u@")));
  },
  "échéancier fin de mois : le 31 retombe sur le dernier jour"() {
    const f = echeancierFlux("TEST", { ...urssaf, nbEcheances: 3, premiereDate: "2027-01-31" });
    assert.deepEqual(
      f.map((x) => x.date),
      ["2027-01-31", "2027-02-28", "2027-03-31"],
    );
  },
  "réglages : les échéanciers entrent dans le prévisionnel"() {
    const ctx = buildTresoContext(TODAY);
    const e = entite({ reglages: { ...DEFAULT_TRESO_REGLAGES, echeanciers: [urssaf] } });
    const flux = buildTresoModel([e], ctx).baseFlux.filter((f) => f.id.startsWith("dette:"));
    assert.equal(flux.length, 6);
  },
  "comptes courants du pilotage ignorés si désactivés"() {
    const ctx = buildTresoContext(TODAY);
    const store = {
      ...defaultStoreForCode("TEST"),
      ccaForecast: [
        {
          id: "1",
          accountNumber: "451100000",
          accountLabel: "C/C SALON BY H",
          monthKey: "2026-12",
          kind: "apport" as const,
          amount: 5500,
        },
      ],
    };
    const avec = buildTresoModel([entite({ store })], ctx).baseFlux.filter(
      (f) => f.source === "cca",
    );
    const sans = buildTresoModel(
      [entite({ store, reglages: { ...DEFAULT_TRESO_REGLAGES, ccaDepuisPilotage: false } })],
      ctx,
    ).baseFlux.filter((f) => f.source === "cca");
    assert.equal(avec.length, 1);
    assert.equal(sans.length, 0);
  },
  "récurrence : dépense mensuelle stable détectée, irrégulière ignorée"() {
    const tx = (d: string, amount: number, label: string, i: number) => ({
      id: `${label}-${i}`,
      date: d,
      amount,
      label,
    });
    const store = {
      ...defaultStoreForCode("TEST"),
      bankTransactions: [
        tx("2026-07-03", -1500, "FAC202606 MOHAND SAID RAHMANI MESELEC", 1),
        tx("2026-08-07", -1500, "FAC202607 MOHAND SAID RAHMANI MESELEC", 2),
        tx("2026-09-10", -1500, "FAC202608 MOHAND SAID RAHMANI MESELEC", 3),
        tx("2026-10-20", -1500, "FAC202609 MOHAND SAID RAHMANI MESELEC", 4),
        tx("2026-07-08", -1150, "Virement pour MALAGASY SERVICE LIMITED", 5),
        tx("2026-08-28", -1000, "Virement pour MALAGASY SERVICE LIMITED", 6),
        tx("2026-09-15", -600, "Virement pour MALAGASY SERVICE LIMITED", 7),
        tx("2026-10-21", -1400, "Virement pour MALAGASY SERVICE LIMITED", 8),
      ],
    };
    const list = detecterRecurrences(entite({ store }), [], TODAY);
    assert.equal(list.length, 1);
    assert.match(list[0]!.libelle, /RAHMANI/);
    procheDe(list[0]!.montant, 1500, "montant");
    assert.equal(list[0]!.prochaineDate, "2026-11-09");
  },
  "récurrence déjà prévue : pas proposée"() {
    const store = {
      ...defaultStoreForCode("TEST"),
      bankTransactions: ["07", "08", "09", "10"].map((m, i) => ({
        id: `o${i}`,
        date: `2026-${m}-26`,
        amount: -79.2,
        label: "ORANGE SA - Votre abonnement fibre",
      })),
    };
    const prevu = [
      {
        id: "rec:1",
        source: "recurrent",
        societeCode: "TEST",
        libelle: "ORANGE (ORANGE)",
        date: "2026-11-26",
      },
    ] as never;
    assert.equal(detecterRecurrences(entite({ store }), prevu, TODAY).length, 0);
    assert.equal(detecterRecurrences(entite({ store }), [], TODAY).length, 1);
  },
  "date antidatée : gardée si réalisée, ramenée à aujourd'hui sinon"() {
    const ctx = buildTresoContext(TODAY);
    const id = "dette:TEST:u@1";
    const date = (statut?: "realise") =>
      buildTresoModel(
        [
          entite({
            reglages: { ...DEFAULT_TRESO_REGLAGES, echeanciers: [urssaf] },
            ajustements: { [id]: { refId: id, societeCode: "TEST", date: "2026-10-30", statut } },
          }),
        ],
        ctx,
      ).baseFlux.find((f) => f.id === id)?.date;
    assert.equal(date("realise"), "2026-10-30");
    assert.equal(date(), TODAY);
  },
};
