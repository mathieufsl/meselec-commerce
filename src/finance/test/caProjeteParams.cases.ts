import type { ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import {
  affactureCaProjete,
  dateEncaissementCaProjete,
  fluxIdCaProjete,
  parseFluxIdCaProjete,
  resolveCaProjetePanel,
} from "@/finance/lib/treso/caProjete";
import { DEFAULT_TRESO_REGLAGES, type TresoReglages } from "@/finance/lib/treso/types";
import { assert } from "./assert";

const snap: ProjectedCaSnapshot = {
  monthKey: "2026-11",
  refreshedAt: null,
  rows: [
    {
      id: "r1",
      projectId: "p-auber",
      projectLabel: "124AUBER",
      client: "AUBER",
      lieu: null,
      secteur: "Tertiaire",
      statutProjet: "commencé",
      rowType: "projete",
      avancementMoPct: null,
      avancementCoutPct: null,
      coutCible: null,
      montantDevis: 200_000,
      montantFacture: 50_000,
      total: 80_000,
      factorable: true,
    },
  ],
};

export const tests = {
  "flux id caproj stable"() {
    const id = fluxIdCaProjete("MESELEC", "p-auber", "2026-11");
    assert(id === "caproj:MESELEC:p-auber@2026-11", id);
    assert(
      JSON.stringify(parseFluxIdCaProjete(id)) ===
        JSON.stringify({ societeCode: "MESELEC", projectId: "p-auber", monthKey: "2026-11" }),
    );
  },

  "factor override chantier > client > ERP"() {
    const project = { id: "p-auber", client: "AUBER", factorable: true as boolean | null };
    assert(affactureCaProjete(project, DEFAULT_TRESO_REGLAGES) === true);

    const banqueClient: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      clientsAffactures: { AUBER: false },
    };
    assert(affactureCaProjete(project, banqueClient) === false);

    const override: TresoReglages = {
      ...banqueClient,
      caProjeteParams: { "p-auber": { affacture: true } },
    };
    assert(affactureCaProjete(project, override) === true);
  },

  "date encaissement forcée ou calculée"() {
    assert(
      dateEncaissementCaProjete("p-auber", "2026-11", DEFAULT_TRESO_REGLAGES, 60) === "2027-01-29",
    );
    const forced: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      caProjeteParams: { "p-auber": { dateEncaissement: "2026-12-15" } },
    };
    assert(dateEncaissementCaProjete("p-auber", "2026-11", forced, 60) === "2026-12-15");
  },

  "resolve panneau détail"() {
    const data = resolveCaProjetePanel(
      "MESELEC",
      "p-auber",
      snap,
      {
        ...DEFAULT_TRESO_REGLAGES,
        caProjeteParams: { "p-auber": { dateEncaissement: "2026-12-24", affacture: false } },
      },
      () => "prive",
    );
    assert(data?.label === "124AUBER", data?.label);
    assert(data?.affacture === false);
    assert(data?.affactureOverride === true);
    assert(data?.dateEncaissement === "2026-12-24");
    assert(data?.caProjeteMoisHt === 80_000);
  },
};
