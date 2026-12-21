import type { DemandeAchat, SupplierInvoice } from "@/finance/lib/dafTypes";
import { demandesAProjeter, fusionnerDemandesAchat } from "@/finance/lib/treso/demandesAchat";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";

function demande(patch: Partial<DemandeAchat>): DemandeAchat {
  return {
    id: "d",
    statut: "bdc_emis",
    dateDemande: TODAY,
    montantTtc: 2400,
    montantHt: 2000,
    fournisseur: "LOXAM",
    ...patch,
  };
}

function facture(patch: Partial<SupplierInvoice>): SupplierInvoice {
  return {
    id: "f",
    supplier: "LOXAM",
    date: "2026-10-31",
    amountTtc: 2400,
    amountHt: 2000,
    ...patch,
  } as SupplierInvoice;
}

export const tests = {
  "demande du jour : payée à 30 j fin de mois"() {
    const [p] = demandesAProjeter([demande({})], [], TODAY);
    assert.equal(p?.echeance, "2026-12-31");
    procheDe(p?.montantTtc ?? 0, 2400, "montant");
  },

  "demande de juillet facturée fin juillet : soldée"() {
    const out = demandesAProjeter(
      [demande({ dateDemande: "2026-07-15" })],
      [facture({ date: "2026-07-31", amountTtc: 2500, amountHt: 2083 })],
      TODAY,
    );
    assert.equal(out.length, 0);
  },

  "demande de septembre sans facture : gardée, en retard"() {
    const [p] = demandesAProjeter([demande({ dateDemande: "2026-09-10" })], [], TODAY);
    // 10 sept. + 30 j = 10 oct. → échéance théorique 31 oct.
    assert.equal(p?.echeance, "2026-10-31");
    assert.equal(p?.joursRetard, 3);
  },

  "demande de plus de 180 j sans facture : abandonnée"() {
    const out = demandesAProjeter([demande({ dateDemande: "2026-03-10" })], [], TODAY);
    assert.equal(out.length, 0);
  },

  "facture globale du mois suivant : couvre plusieurs demandes"() {
    const out = demandesAProjeter(
      [
        demande({
          id: "a",
          fournisseur: "YESS ELECTRIQUE",
          dateDemande: "2026-09-08",
          montantTtc: 967,
        }),
        demande({
          id: "b",
          fournisseur: "YESS ELECTRIQUE",
          dateDemande: "2026-09-15",
          montantTtc: 945,
        }),
        demande({
          id: "c",
          fournisseur: "YESS ELECTRIQUE",
          dateDemande: "2026-09-29",
          montantTtc: 867,
        }),
      ],
      [
        facture({
          supplier: "YESS ELECTRIQUE SAS",
          date: "2026-10-05",
          amountTtc: 2779,
          amountHt: 2316,
        }),
      ],
      TODAY,
    );
    assert.equal(out.length, 0);
  },

  "demande d'octobre couverte par le relevé mensuel du fournisseur"() {
    const out = demandesAProjeter(
      [
        demande({ id: "a", dateDemande: "2026-10-05", montantTtc: 1200, montantHt: 1000 }),
        demande({ id: "b", dateDemande: "2026-10-20", montantTtc: 1800, montantHt: 1500 }),
      ],
      [facture({ amountTtc: 2000, amountHt: 1667 })],
      TODAY,
    );
    // 3 000 demandés, 2 000 facturés : reste 1 000 sur la plus récente.
    assert.equal(out.length, 1);
    assert.equal(out[0]?.demande.id, "b");
    procheDe(out[0]?.montantTtc ?? 0, 1000, "reste");
    assert.equal(out[0]?.echeance, "2026-11-30");
  },

  "facture d'un autre fournisseur : ne solde rien"() {
    const out = demandesAProjeter(
      [demande({ dateDemande: "2026-10-20" })],
      [facture({ supplier: "REXEL" })],
      TODAY,
    );
    procheDe(out[0]?.montantTtc ?? 0, 2400, "montant");
  },

  "facture de novembre au même montant : solde la demande du jour"() {
    const out = demandesAProjeter([demande({})], [facture({ date: "2026-11-03" })], TODAY);
    assert.equal(out.length, 0);
  },

  "id Pennylane de Suivi (UUID) différent de celui des factures : le nom suffit"() {
    const out = demandesAProjeter(
      [demande({ dateDemande: "2026-10-20", pennylaneSupplierId: "0198ed6f-e1f2-7514" })],
      [facture({ supplierId: "179288498" })],
      TODAY,
    );
    assert.equal(out.length, 0);
  },

  "LACROIXCITY ↔ LACROIX SMART LIGHTING même montant : solde la DA"() {
    const out = demandesAProjeter(
      [
        demande({
          id: "lacroix-da",
          fournisseur: "LACROIXCITY",
          dateDemande: "2026-09-01",
          montantTtc: 2800,
          montantHt: 2333,
        }),
      ],
      [
        facture({
          supplier: "LACROIX SMART LIGHTING FRANCE",
          date: "2026-10-15",
          amountTtc: 2800,
          amountHt: 2333,
        }),
      ],
      TODAY,
    );
    assert.equal(out.length, 0);
  },

  "racine souple sans même montant : ne solde pas via facture globale"() {
    const out = demandesAProjeter(
      [
        demande({
          id: "lacroix-da",
          fournisseur: "LACROIXCITY",
          dateDemande: "2026-09-01",
          montantTtc: 1000,
          montantHt: 833,
        }),
      ],
      [
        facture({
          supplier: "LACROIX SMART LIGHTING FRANCE",
          date: "2026-10-15",
          amountTtc: 5000,
          amountHt: 4167,
        }),
      ],
      TODAY,
    );
    // Pas d'inclusion stricte → pas de consommation FIFO ; DA reste.
    assert.equal(out.length, 1);
    procheDe(out[0]?.montantTtc ?? 0, 1000, "montant");
  },

  "resynchro : inchangées gardées, modifiées, nouvelles et sorties comptées"() {
    const a = demande({ id: "a" });
    const b = demande({ id: "b" });
    const c = demande({ id: "c" });
    const f = fusionnerDemandesAchat(
      [a, b, c],
      [demande({ id: "a" }), demande({ id: "b", montantTtc: 3000 }), demande({ id: "d" })],
    );
    assert.equal(f.demandes[0], a);
    assert.equal(f.demandes[1]?.montantTtc, 3000);
    assert.deepEqual([f.ajoutees, f.modifiees, f.retirees], [1, 1, 1]);
  },
};
