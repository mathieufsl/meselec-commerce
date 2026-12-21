import type { DemandeAchat, SupplierInvoice } from "@/finance/lib/dafTypes";
import {
  achatsEngagesParMois,
  consommerEnveloppes,
  estEnveloppeManuel,
} from "@/finance/lib/treso/enveloppeAchats";
import type { TresoFluxManuel } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-10";

function demande(patch: Partial<DemandeAchat>): DemandeAchat {
  return {
    id: "d1",
    statut: "bdc_emis",
    dateDemande: "2026-12-05",
    montantTtc: 12_000,
    montantHt: 10_000,
    fournisseur: "LOXAM",
    ...patch,
  };
}

function manuel(patch: Partial<TresoFluxManuel>): TresoFluxManuel {
  return {
    id: "m1",
    societeCode: "MESELEC",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Achats décembre",
    montantHt: 25_000,
    tauxTva: 0.2,
    date: "2026-12-15",
    recurrence: "ponctuel",
    statut: "hypothese",
    ...patch,
  };
}

export const tests = {
  "hypothèse fournisseurs = enveloppe par défaut"() {
    assert.equal(estEnveloppeManuel(manuel({}), undefined), true);
    assert.equal(estEnveloppeManuel(manuel({ statut: "certain" }), undefined), false);
    assert.equal(
      estEnveloppeManuel(manuel({ statut: "certain" }), { m1: true }),
      true,
    );
    assert.equal(
      estEnveloppeManuel(manuel({}), { m1: false }),
      false,
    );
  },

  "30k enveloppe − 18k DA = 12k reliquat"() {
    const engages = achatsEngagesParMois({
      code: "MESELEC",
      demandesAchat: [demande({ montantTtc: 18_000, montantHt: 15_000 })],
      supplierInvoices: [],
      today: TODAY,
      facturesOuvertes: [],
    });
    procheDe(engages.parMois.get("2026-12") ?? 0, 18_000, "engagé");

    const meta = consommerEnveloppes(
      [{ key: "man:m1@0", mois: "2026-12", montantTtc: 30_000 }],
      engages,
    ).get("man:m1@0");
    procheDe(meta?.prevu ?? 0, 30_000, "prévu");
    procheDe(meta?.engage ?? 0, 18_000, "consommé");
    procheDe(meta?.reste ?? 0, 12_000, "reliquat");
  },

  "DA hors enveloppe ne mange pas le budget"() {
    const engages = achatsEngagesParMois({
      code: "MESELEC",
      demandesAchat: [
        demande({ id: "ok", montantTtc: 10_000, montantHt: 8333 }),
        demande({ id: "extra", montantTtc: 7_000, montantHt: 5833 }),
      ],
      supplierInvoices: [],
      today: TODAY,
      horsEnveloppe: { "da:MESELEC:extra": true },
      facturesOuvertes: [],
    });
    procheDe(engages.parMois.get("2026-12") ?? 0, 10_000, "dans enveloppe");
    procheDe(engages.horsParMois.get("2026-12") ?? 0, 7_000, "hors enveloppe");

    const meta = consommerEnveloppes(
      [{ key: "e", mois: "2026-12", montantTtc: 30_000 }],
      engages,
    ).get("e");
    procheDe(meta?.reste ?? 0, 20_000, "reliquat");
    procheDe(meta?.horsBudget ?? 0, 7_000, "hors budget");
  },

  "plusieurs enveloppes : les plus grosses mangées d'abord"() {
    const engages = achatsEngagesParMois({
      code: "MESELEC",
      demandesAchat: [demande({ montantTtc: 20_000, montantHt: 16_667 })],
      supplierInvoices: [],
      today: TODAY,
      facturesOuvertes: [],
    });
    const meta = consommerEnveloppes(
      [
        { key: "gros", mois: "2026-12", montantTtc: 25_000 },
        { key: "petit", mois: "2026-12", montantTtc: 10_000 },
      ],
      engages,
    );
    procheDe(meta.get("gros")?.reste ?? 0, 5_000, "gros");
    procheDe(meta.get("petit")?.reste ?? 0, 10_000, "petit intact");
  },

  "facture ouverte consomme aussi l'enveloppe"() {
    const inv = {
      id: "f1",
      supplier: "YESS",
      date: "2026-12-10",
      amountTtc: 4_000,
      amountHt: 3_333,
    } as SupplierInvoice;
    const engages = achatsEngagesParMois({
      code: "MESELEC",
      demandesAchat: [],
      supplierInvoices: [inv],
      today: TODAY,
      facturesOuvertes: [
        {
          id: "si:MESELEC:f1",
          dateFacture: "2026-12-10",
          montantTtc: 4_000,
          categorie: "fournisseurs",
        },
      ],
    });
    procheDe(engages.parMois.get("2026-12") ?? 0, 4_000, "facture");
  },
};
