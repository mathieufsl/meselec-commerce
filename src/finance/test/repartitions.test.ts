import { buildTresoContext } from "@/finance/lib/treso/engine";
import { appliquerRepartitions, repartitionParDefaut } from "@/finance/lib/treso/repartitions";
import type { TresoFlux } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";
const ctx = buildTresoContext(TODAY);
const yess = {
  id: "si:MESELEC:yess",
  editId: "si:MESELEC:yess",
  source: "facture_fournisseur",
  societeCode: "MESELEC",
  sens: "sortie",
  categorie: "fournisseurs",
  libelle: "YESS ELECTRIQUE · NAN-008119",
  montant: 16430.9,
  montantHt: 13692.42,
  tva: 2738.48,
  date: "2026-11-04",
  dateOrigine: "2026-10-31",
  statut: "probable",
  draggable: true,
} as TresoFlux;

export const tests = {
  "par défaut : moitié fin de mois, moitié fin du mois suivant"() {
    const p = repartitionParDefaut(16430.9, TODAY);
    assert.deepEqual(
      p.map((x) => x.date),
      ["2026-11-30", "2026-12-31"],
    );
    procheDe(p[0]!.montant + p[1]!.montant, 16430.9, "total");
  },
  "un flux réparti devient une ligne par part, total conservé"() {
    const out = appliquerRepartitions(
      [yess],
      { [yess.editId]: repartitionParDefaut(16430.9, TODAY) },
      ctx,
    );
    assert.equal(out.length, 2);
    assert.deepEqual(
      out.map((f) => f.date),
      ["2026-11-30", "2026-12-31"],
    );
    procheDe(
      out.reduce((s, f) => s + f.montant, 0),
      16430.9,
      "TTC",
    );
    procheDe(
      out.reduce((s, f) => s + f.tva, 0),
      2738.48,
      "TVA",
    );
    assert.deepEqual(
      out.map((f) => f.repartition),
      [
        { index: 1, nb: 2 },
        { index: 2, nb: 2 },
      ],
    );
  },
  "reste dû réduit depuis : chaque part garde sa proportion"() {
    const out = appliquerRepartitions(
      [{ ...yess, montant: 8000, montantHt: 6666.67, tva: 1333.33 }],
      {
        [yess.editId]: [
          { date: "2026-11-30", montant: 4000 },
          { date: "2026-12-31", montant: 12000 },
        ],
      },
      ctx,
    );
    procheDe(out[0]!.montant, 2000, "part 1");
    procheDe(out[1]!.montant, 6000, "part 2");
  },
  "part passée : ramenée à aujourd'hui"() {
    const out = appliquerRepartitions(
      [yess],
      {
        [yess.editId]: [
          { date: "2026-10-15", montant: 8000 },
          { date: "2026-12-31", montant: 8430.9 },
        ],
      },
      ctx,
    );
    assert.equal(out[0]!.date, TODAY);
  },
};
