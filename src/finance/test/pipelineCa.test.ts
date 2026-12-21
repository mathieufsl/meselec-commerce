import type { ClientInvoice, ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import {
  caCouvertParMois,
  caProjectionNet,
  consommerPipelineCa,
  estPipelineCaManuel,
} from "@/finance/lib/treso/pipelineCa";
import type { TresoFluxManuel } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

function manuel(patch: Partial<TresoFluxManuel>): TresoFluxManuel {
  return {
    id: "pipe1",
    societeCode: "MESELEC",
    sens: "entree",
    categorie: "prive",
    libelle: "Pipeline décembre",
    montantHt: 100_000,
    tauxTva: 0.2,
    date: "2026-12-15",
    recurrence: "ponctuel",
    statut: "hypothese",
    ...patch,
  };
}

export const tests = {
  "hypothèse client = pipeline ; probable et certain non"() {
    assert.equal(estPipelineCaManuel(manuel({})), true);
    assert.equal(estPipelineCaManuel(manuel({ statut: "probable" })), false);
    assert.equal(estPipelineCaManuel(manuel({ statut: "certain" })), false);
    assert.equal(estPipelineCaManuel(manuel({ sens: "sortie", categorie: "fournisseurs" })), false);
  },

  "projection nette : 120k proj − 100k pipeline = 20k"() {
    procheDe(caProjectionNet(120_000, 100_000), 20_000, "net");
    procheDe(caProjectionNet(80_000, 100_000), 0, "pipeline couvre tout");
  },

  "CA projeté ERP ne mange plus les manuels (flux caproj séparés)"() {
    const snap: ProjectedCaSnapshot = {
      monthKey: "2026-12",
      refreshedAt: "2026-12-01T10:00:00Z",
      rows: [
        {
          id: "p:projete",
          projectId: "p",
          projectLabel: "94BEN045",
          client: "BENTIN",
          lieu: null,
          secteur: null,
          statutProjet: "",
          rowType: "projete",
          avancementMoPct: null,
          avancementCoutPct: null,
          coutCible: null,
          montantDevis: null,
          montantFacture: null,
          total: 70_000,
          factorable: null,
        },
      ],
    };
    const couvert = caCouvertParMois({ invoices: [], projectedCaSnapshot: snap });
    assert.equal(couvert.get("2026-12") ?? 0, 0);

    const meta = consommerPipelineCa(
      [{ key: "man:pipe1@0", mois: "2026-12", montantTtc: 120_000 }],
      couvert,
    ).get("man:pipe1@0");
    procheDe(meta?.reste ?? 0, 120_000, "manuel intact");
  },

  "factures clients mangent seulement les hypothèses pipeline"() {
    const inv: ClientInvoice = {
      id: "1",
      date: "2026-12-10",
      amountTtc: 50_000,
      amountHt: 41_666.67,
      client: "ACME",
      status: "emise",
    } as ClientInvoice;
    const couvert = caCouvertParMois({ invoices: [inv], projectedCaSnapshot: null });
    procheDe(couvert.get("2026-12") ?? 0, 50_000, "facture");
    const meta = consommerPipelineCa(
      [{ key: "man:pipe1@0", mois: "2026-12", montantTtc: 50_000 }],
      couvert,
    ).get("man:pipe1@0");
    procheDe(meta?.reste ?? 0, 0, "pipeline soldé");
  },
};
