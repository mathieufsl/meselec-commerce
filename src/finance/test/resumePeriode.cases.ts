import type { TresoFlux } from "@/finance/lib/treso/types";
import { resumeParMois, resumePeriode } from "@/finance/lib/treso/resumeJour";
import { assert, procheDe } from "./assert";

function flux(
  partial: Pick<TresoFlux, "id" | "date" | "sens" | "montant"> & Partial<TresoFlux>,
): TresoFlux {
  return {
    societeCode: "MESELEC",
    categorie: partial.sens === "entree" ? "prive" : "fournisseurs",
    libelle: partial.id,
    statut: "certain",
    source: "manuel",
    editId: partial.id,
    ...partial,
  } as TresoFlux;
}

const fakeTimeline = {
  days: [
    { date: "2026-11-01", solde: 10_000 },
    { date: "2026-11-30", solde: 8_000 },
    { date: "2026-12-15", solde: 5_000 },
  ],
  indexByDate: new Map([
    ["2026-11-01", 0],
    ["2026-11-30", 1],
    ["2026-12-15", 2],
  ]),
  debutIdx: 0,
} as unknown as import("@/finance/lib/treso/engine").TresoTimeline;

export const tests = {
  "resume période : encaissements et décaissements du jour à fin de mois"() {
    const list = [
      flux({ id: "e1", date: "2026-11-03", sens: "entree", montant: 12_000 }),
      flux({ id: "e2", date: "2026-11-20", sens: "entree", montant: 8_000 }),
      flux({ id: "s1", date: "2026-11-10", sens: "sortie", montant: 5_000 }),
      flux({ id: "hors", date: "2026-12-01", sens: "entree", montant: 99_000 }),
    ];
    const r = resumePeriode(list, fakeTimeline, "2026-11-03", "2026-11-30");
    procheDe(r.entrees, 20_000, "entrees");
    procheDe(r.sorties, 5_000, "sorties");
    procheDe(r.net, 15_000, "net");
    assert.equal(r.flux.length, 3);
    assert.equal(r.mois.length, 1);
  },

  "resume par mois : découpe nov / déc"() {
    const list = [
      flux({ id: "n1", date: "2026-11-05", sens: "entree", montant: 10_000 }),
      flux({ id: "n2", date: "2026-11-12", sens: "sortie", montant: 3_000 }),
      flux({ id: "d1", date: "2026-12-02", sens: "sortie", montant: 4_000 }),
      flux({ id: "d2", date: "2026-12-10", sens: "entree", montant: 2_000 }),
    ];
    const mois = resumeParMois(list, "2026-11-01", "2026-12-31");
    assert.equal(mois.length, 2);
    procheDe(mois[0]!.entrees, 10_000, "nov entrees");
    procheDe(mois[0]!.sorties, 3_000, "nov sorties");
    procheDe(mois[1]!.entrees, 2_000, "dec entrees");
    procheDe(mois[1]!.sorties, 4_000, "dec sorties");
  },
};
