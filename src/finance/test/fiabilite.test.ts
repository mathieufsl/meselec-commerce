import { defaultStoreForCode, type DafStore } from "@/finance/lib/dafTypes";
import type { EntiteInput } from "@/finance/lib/treso/engine";
import {
  controleCloture,
  controleDelaisClients,
  controleDetteSociale,
  controleDoublonsDemandeFacture,
  controleRapprochement,
  controleSync,
  controlesFiabilite,
} from "@/finance/lib/treso/fiabilite";
import { DEFAULT_TRESO_REGLAGES, type TresoFlux } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";
const NOW = Date.parse("2026-11-03T10:00:00Z");

function store(patch: Partial<DafStore> = {}): DafStore {
  return { ...defaultStoreForCode("TEST"), ...patch };
}
function entite(s: DafStore): EntiteInput {
  return { code: "TEST", store: s, reglages: DEFAULT_TRESO_REGLAGES, manuels: [], ajustements: {} };
}
const tb = (d: number, c: number) => [
  {
    number: "5121003",
    formatted_number: "512100300",
    label: "Banque",
    debits: String(d),
    credits: String(c),
  },
];

export const tests = {
  "sync récente : ok, ancienne : critique"() {
    assert.equal(
      controleSync("T", store({ lastSyncAt: "2026-11-03T08:00:00Z" }), NOW).niveau,
      "ok",
    );
    assert.equal(
      controleSync("T", store({ lastSyncAt: "2026-11-01T08:00:00Z" }), NOW).niveau,
      "attention",
    );
    assert.equal(
      controleSync("T", store({ lastSyncAt: "2026-10-20T08:00:00Z" }), NOW).niveau,
      "critique",
    );
    assert.equal(controleSync("T", store({}), NOW).niveau, "critique");
  },
  "banque et compta identiques : ok"() {
    const s = store({
      trialBalanceRowsByMonth: { "2026-10": tb(1000, 400) },
      bankTransactions: [
        { id: "1", date: "2026-10-05", amount: 1000 },
        { id: "2", date: "2026-10-09", amount: -400 },
      ],
    });
    assert.equal(controleRapprochement("T", s, TODAY).niveau, "ok");
  },
  "opération bancaire non comptabilisée : écart signalé"() {
    const s = store({
      trialBalanceRowsByMonth: { "2026-10": tb(1000, 400) },
      bankTransactions: [
        { id: "1", date: "2026-10-05", amount: 1000 },
        { id: "2", date: "2026-10-09", amount: -400 },
        { id: "3", date: "2026-10-20", amount: -6000 },
      ],
    });
    const c = controleRapprochement("T", s, TODAY);
    assert.equal(c.niveau, "critique");
    procheDe(c.montant ?? 0, 6000, "écart");
  },
  "mois précédent peu chargé : non clôturé"() {
    const charges = (v: number) => ({ produits: 0, charges: v });
    const s = store({
      trialBalanceByMonth: {
        "2026-04": charges(160000),
        "2026-05": charges(104000),
        "2026-06": charges(120000),
        "2026-07": charges(171000),
        "2026-08": charges(101000),
        "2026-09": charges(110000),
        "2026-10": charges(35870),
      },
    });
    const c = controleCloture("T", s, TODAY);
    assert.equal(c?.niveau, "attention");
    assert.match(c?.titre ?? "", /octobre 2026/i);
  },
  "dette sociale : critique sans plan, partielle, puis ok"() {
    const s = store({ socialDebt: [{ organism: "URSSAF", amount: 8565 }] });
    assert.equal(controleDetteSociale(entite(s), [])?.niveau, "critique");
    const plan = (montant: number) => ({
      ...entite(s),
      reglages: {
        ...DEFAULT_TRESO_REGLAGES,
        echeanciers: [
          {
            id: "u",
            nature: "dette_sociale" as const,
            libelle: "URSSAF",
            sens: "sortie" as const,
            categorie: "charges_sociales" as const,
            montant,
            nbEcheances: 3,
            premiereDate: "2026-11-15",
            periodiciteMois: 1,
          },
        ],
      },
    });
    assert.equal(controleDetteSociale(plan(5000), [])?.niveau, "attention");
    assert.equal(controleDetteSociale(plan(23594), [])?.niveau, "ok");
  },
  "client sans délai convenu, accents et casse ignorés"() {
    const s = store({
      clientTerms: [
        {
          id: "1",
          clientName: "Électricité Générale",
          paymentTermsLabel: "45 FDM",
          delayDays: 45,
          active: true,
        },
      ],
      clientInvoices: [
        { id: "a", client: "ELECTRICITE GENERALE", remainingAmountTtc: 1000 },
        { id: "d", client: "AVEC ECHEANCE", remainingAmountTtc: 9000, dueDate: "2026-12-31" },
        { id: "b", client: "ERI MARCHE", remainingAmountTtc: 27000 },
        { id: "c", client: "ERI MARCHE", remainingAmountTtc: 5000, status: "paye" },
      ],
    });
    const c = controleDelaisClients(entite(s));
    assert.equal(c?.items?.length, 1);
    assert.equal(c?.items?.[0]?.label, "ERI MARCHE");
    procheDe(c?.montant ?? 0, 27000, "montant");
  },
  "plusieurs sociétés : un constat sans montant n'apparaît qu'une fois"() {
    const a = { ...entite(store()), code: "A" };
    const b = { ...entite(store()), code: "B" };
    const r = controlesFiabilite([a, b], [], TODAY, NOW);
    const sync = r.controles.filter((c) => c.id.startsWith("sync:"));
    assert.equal(sync.length, 1);
    assert.equal(sync[0]?.societeCode, "A, B");
  },
  "rapport : niveau global = pire contrôle, points à traiter en tête"() {
    const s = store({
      socialDebt: [{ organism: "CIBTP", amount: 31903 }],
      lastSyncAt: "2026-11-03T09:00:00Z",
    });
    const r = controlesFiabilite([entite(s)], [], TODAY, NOW);
    assert.equal(r.niveau, "critique");
    assert.ok(r.aTraiter.every((c) => c.niveau !== "ok"));
    assert.equal(r.controles[0]?.niveau, "critique");
  },
  "DA et facture noms proches + montants voisins : attention doublon"() {
    const flux = [
      {
        id: "da:TEST:1",
        editId: "da:TEST:1",
        source: "demande_achat" as const,
        societeCode: "TEST",
        sens: "sortie" as const,
        categorie: "fournisseurs" as const,
        libelle: "LACROIXCITY",
        tiers: "LACROIXCITY",
        montant: 2800,
        montantHt: 2333,
        tva: 467,
        date: "2026-11-20",
        dateOrigine: "2026-11-20",
        statut: "probable" as const,
      },
      {
        id: "si:TEST:1",
        editId: "si:TEST:1",
        source: "facture_fournisseur" as const,
        societeCode: "TEST",
        sens: "sortie" as const,
        categorie: "fournisseurs" as const,
        libelle: "LACROIX SMART LIGHTING",
        tiers: "LACROIX SMART LIGHTING FRANCE",
        montant: 2750,
        montantHt: 2292,
        tva: 458,
        date: "2026-11-15",
        dateOrigine: "2026-11-15",
        statut: "probable" as const,
        paiementPrepare: true,
      },
    ] satisfies TresoFlux[];
    const c = controleDoublonsDemandeFacture(entite(store()), flux);
    assert.equal(c?.niveau, "attention");
    assert.equal(c?.items?.length, 1);
  },
};
