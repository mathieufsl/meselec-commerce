import type { ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import { DEFAULT_TRESO_REGLAGES, type TresoReglages } from "@/finance/lib/treso/types";
import {
  affaireCommencee,
  moisSuivantDe,
  nomAffairePipeline,
  pipelineAffairesAEmettre,
  reliquatMoisSuivantHt,
  suggestionsPipelineAffaires,
} from "@/finance/lib/treso/pipelineAffaires";
import type { ProjectPilotageRow } from "@/finance/lib/projectedCa";
import { assert, procheDe } from "./assert";

function project(patch: Partial<ProjectPilotageRow>): ProjectPilotageRow {
  return {
    id: "p1",
    label: "109OR2042",
    client: "ATELIER ORWEL",
    lieu: null,
    secteur: "Tertiaire",
    statut: "En cours",
    caSigneHt: 10_000,
    caFactureHt: 0,
    resteAFacturerHt: 10_000,
    caProjeteMoisHt: 3_000,
    caRealiseMoisHt: 0,
    coutMois: 2_000,
    coutCibleHt: 8_000,
    margeCibleHt: 2_000,
    avancementMoPct: 30,
    factorable: true,
    joursBudget: 20,
    joursConsommes: 6,
    joursMoCeMois: 4,
    joursMoMoisSuivant: 10,
    ...patch,
  };
}

function snap(projects: ProjectPilotageRow[], monthKey = "2026-11"): ProjectedCaSnapshot {
  return {
    monthKey,
    refreshedAt: null,
    rows: projects.flatMap((p) => [
      {
        id: `${p.id}:projete`,
        projectId: p.id,
        projectLabel: p.label,
        client: p.client,
        lieu: p.lieu,
        secteur: p.secteur,
        statutProjet: p.statut,
        rowType: "projete" as const,
        avancementMoPct: p.avancementMoPct,
        avancementCoutPct: null,
        coutCible: p.coutCibleHt,
        montantDevis: p.caSigneHt,
        montantFacture: p.caFactureHt,
        total: p.caProjeteMoisHt,
        factorable: p.factorable,
        joursBudget: p.joursBudget,
        joursConsommes: p.joursConsommes,
        joursMoCeMois: p.joursMoCeMois,
        joursMoMoisSuivant: p.joursMoMoisSuivant,
      },
      {
        id: `${p.id}:cout`,
        projectId: p.id,
        projectLabel: p.label,
        client: p.client,
        lieu: p.lieu,
        secteur: p.secteur,
        statutProjet: p.statut,
        rowType: "cout" as const,
        avancementMoPct: p.avancementMoPct,
        avancementCoutPct: null,
        coutCible: p.coutCibleHt,
        montantDevis: p.caSigneHt,
        montantFacture: p.caFactureHt,
        total: p.coutMois,
        factorable: p.factorable,
        joursBudget: p.joursBudget,
        joursConsommes: p.joursConsommes,
        joursMoCeMois: p.joursMoCeMois,
        joursMoMoisSuivant: p.joursMoMoisSuivant,
      },
    ]),
  };
}

export const tests = {
  "mois suivant de novembre = décembre"() {
    assert.equal(moisSuivantDe("2026-11"), "2026-12");
  },

  "nom affiché : client en titre, n° affaire en sous-titre"() {
    const n = nomAffairePipeline({
      label: "125BOU045",
      client: "LE BOURGET",
      lieu: "Bourget",
    });
    assert.equal(n.titre, "LE BOURGET");
    assert.equal(n.sousTitre, "125BOU045 · Bourget");
  },

  "reliquat : 10k − 3k projetés = 7k"() {
    procheDe(reliquatMoisSuivantHt(project({})), 7_000, "reliquat");
  },

  "reliquat : déjà tout projeté ce mois → 0"() {
    assert.equal(
      reliquatMoisSuivantHt(project({ caProjeteMoisHt: 10_000, resteAFacturerHt: 10_000 })),
      0,
    );
  },

  "reliquat : partiellement facturé"() {
    procheDe(
      reliquatMoisSuivantHt(
        project({
          caFactureHt: 2_000,
          resteAFacturerHt: 8_000,
          caProjeteMoisHt: 3_000,
        }),
      ),
      5_000,
      "8k reste − 3k",
    );
  },

  "affaire avec coût / avancement = commencée"() {
    assert.equal(affaireCommencee(project({})), true);
    assert.equal(
      affaireCommencee(
        project({
          coutMois: 0,
          caProjeteMoisHt: 0,
          caRealiseMoisHt: 0,
          joursConsommes: 0,
          avancementMoPct: 0,
          statut: "Devis",
        }),
      ),
      false,
    );
  },

  "suggestions : une affaire en attente pour décembre"() {
    const list = suggestionsPipelineAffaires({
      snapshot: snap([project({})]),
      reglages: DEFAULT_TRESO_REGLAGES,
      societeCode: "MESELEC",
      classifyClient: () => "prive",
      delaiForType: () => 60,
    });
    assert.equal(list.length, 1);
    assert.equal(list[0]!.monthKeyCible, "2026-12");
    procheDe(list[0]!.montantHt, 7_000, "suggestion");
    assert.equal(list[0]!.decision, "attente");
  },

  "acceptée → émise dans le moteur, montant live"() {
    const reglages: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      caProjeteParams: {
        p1: { pipelineMois: "2026-12", pipelineAccepte: true, affacture: true },
      },
    };
    const emitted = pipelineAffairesAEmettre({
      snapshot: snap([project({})]),
      reglages,
      todayMonthKey: "2026-11",
    });
    assert.equal(emitted.length, 1);
    procheDe(emitted[0]!.montantHt, 7_000, "émis");
    assert.equal(emitted[0]!.affacture, true);

    // Si le CA projeté nov. passe à 4 k, le reliquat déc. suit → 6 k.
    const emitted2 = pipelineAffairesAEmettre({
      snapshot: snap([project({ caProjeteMoisHt: 4_000, resteAFacturerHt: 10_000 })]),
      reglages,
      todayMonthKey: "2026-11",
    });
    procheDe(emitted2[0]!.montantHt, 6_000, "sync live");
  },

  "refusée : pas émise"() {
    const reglages: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      caProjeteParams: {
        p1: { pipelineMois: "2026-12", pipelineAccepte: false },
      },
    };
    assert.equal(
      pipelineAffairesAEmettre({
        snapshot: snap([project({})]),
        reglages,
        todayMonthKey: "2026-11",
      }).length,
      0,
    );
  },

  "montant HT saisi : override le reliquat"() {
    const reglages: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      caProjeteParams: {
        p1: {
          pipelineMois: "2026-12",
          pipelineAccepte: true,
          pipelineMontantHt: 12_500,
        },
      },
    };
    const list = suggestionsPipelineAffaires({
      snapshot: snap([project({})]),
      reglages,
      societeCode: "MESELEC",
      classifyClient: () => "prive",
      delaiForType: () => 60,
    });
    procheDe(list[0]!.montantCalculeHt, 7_000, "calculé");
    procheDe(list[0]!.montantHt, 12_500, "forcé");
    assert.equal(list[0]!.montantForce, true);

    const emitted = pipelineAffairesAEmettre({
      snapshot: snap([project({})]),
      reglages,
      todayMonthKey: "2026-11",
    });
    procheDe(emitted[0]!.montantHt, 12_500, "émis forcé");
  },

  "mois cible déjà dans le snapshot avec CA : pas de doublon pipeline"() {
    const reglages: TresoReglages = {
      ...DEFAULT_TRESO_REGLAGES,
      caProjeteParams: {
        p1: { pipelineMois: "2026-12", pipelineAccepte: true },
      },
    };
    // Snapshot déjà en décembre avec du CA projeté pour p1 → caproj s'en charge.
    const emitted = pipelineAffairesAEmettre({
      snapshot: snap(
        [project({ caProjeteMoisHt: 5_000, resteAFacturerHt: 7_000 })],
        "2026-12",
      ),
      reglages,
      todayMonthKey: "2026-12",
    });
    assert.equal(emitted.length, 0);
  },
};
