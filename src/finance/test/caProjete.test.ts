import type { ClientInvoice, ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import { buildProjectPilotageRows } from "@/finance/lib/projectedCa";
import {
  caProjetePourProjection,
  caProjeteRestantParProjet,
  resumeCaProjete,
} from "@/finance/lib/treso/caProjete";
import { assert, procheDe } from "./assert";

const snap: ProjectedCaSnapshot = {
  monthKey: "2026-11",
  refreshedAt: "2026-11-03T10:00:00.000Z",
  rows: [
    {
      id: "1",
      projectId: "p1",
      projectLabel: "Chantier A",
      client: "ACME",
      lieu: null,
      secteur: null,
      statutProjet: "en_cours",
      rowType: "projete",
      avancementMoPct: 50,
      avancementCoutPct: null,
      coutCible: 80_000,
      montantDevis: 100_000,
      montantFacture: 40_000,
      total: 25_000,
    },
    {
      id: "2",
      projectId: "p1",
      projectLabel: "Chantier A",
      client: "ACME",
      lieu: null,
      secteur: null,
      statutProjet: "en_cours",
      rowType: "realise",
      avancementMoPct: 50,
      avancementCoutPct: null,
      coutCible: 80_000,
      montantDevis: 100_000,
      montantFacture: 40_000,
      total: 10_000,
    },
    {
      id: "3",
      projectId: "p2",
      projectLabel: "Chantier B",
      client: "BETA",
      lieu: null,
      secteur: null,
      statutProjet: "en_cours",
      rowType: "projete",
      avancementMoPct: null,
      avancementCoutPct: null,
      coutCible: null,
      montantDevis: 50_000,
      montantFacture: 0,
      total: 15_000,
    },
  ],
};

export const tests = {
  "resume CA projeté HT / TTC"() {
    const r = resumeCaProjete(snap)!;
    assert.equal(r.monthKey, "2026-11");
    assert.equal(r.nbProjets, 2);
    procheDe(r.caProjeteMoisHt, 40_000, "projeté");
    procheDe(r.caRealiseMoisHt, 10_000, "réalisé");
    procheDe(r.caProjeteMoisTtc, 48_000, "TTC 20 %");
  },

  "suggestion projection = CA projeté mois"() {
    assert.equal(caProjetePourProjection(snap), 40_000);
    assert.equal(caProjetePourProjection(null), null);
  },

  "facture AXIMUM mange le CA projeté 103AXI045"() {
    const axi: ProjectedCaSnapshot = {
      monthKey: "2026-11",
      refreshedAt: "2026-11-27T10:00:00.000Z",
      rows: [
        {
          id: "1",
          projectId: "103AXI045",
          projectLabel: "103AXI045",
          client: "AXIMUM",
          lieu: null,
          secteur: null,
          statutProjet: "en_cours",
          rowType: "projete",
          avancementMoPct: null,
          avancementCoutPct: null,
          coutCible: null,
          montantDevis: 50_000,
          montantFacture: 14_392,
          total: 9_749.75,
        },
      ],
    };
    const inv = {
      id: "F20261112329",
      client: "AXIMUM",
      number: "F20261112329",
      amountTtc: 17_271.18,
      amountHt: 14_392.65,
      remainingAmountTtc: 3_454.24,
      paymentStatus: "partially_paid",
      date: "2026-11-12",
      dueDate: "2026-12-31",
    } as ClientInvoice;
    const projects = buildProjectPilotageRows(axi);
    const restant = caProjeteRestantParProjet(projects, [inv], "2026-11");
    assert.equal(restant.get("103AXI045"), 0);
  },

  "ancienne facture Bentin ne vide pas le CA projeté de décembre"() {
    const snap: ProjectedCaSnapshot = {
      monthKey: "2026-12",
      refreshedAt: "2026-12-04T10:00:00.000Z",
      rows: [
        {
          id: "1",
          projectId: "94BEN045",
          projectLabel: "94BEN045",
          client: "BENTIN SAS",
          lieu: null,
          secteur: null,
          statutProjet: "en_cours",
          rowType: "projete",
          avancementMoPct: null,
          avancementCoutPct: null,
          coutCible: null,
          montantDevis: 200_000,
          montantFacture: 88_450,
          total: 55_000,
        },
      ],
    };
    const ancienne = {
      id: "F20261116333",
      client: "BENTIN SAS",
      number: "F20261116333",
      amountTtc: 88_450.5,
      amountHt: 73_708.75,
      remainingAmountTtc: 0,
      paymentStatus: "fully_paid",
      date: "2026-11-16",
      dueDate: "2026-12-31",
    } as ClientInvoice;
    const projects = buildProjectPilotageRows(snap);
    const restant = caProjeteRestantParProjet(projects, [ancienne], "2026-12");
    procheDe(restant.get("94BEN045") ?? 0, 55_000, "CA déc intact");
  },
};
