// Non-régression : prévisionnel sur seed MESELEC (factured flag + réglages, sans Excel).
import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildTresoContext,
  buildTresoModel,
  runScenario,
  scenarioParams,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";

function calcul() {
  const e: EntiteInput = {
    code: "MESELEC",
    store: defaultStoreForCode("MESELEC"),
    reglages: DEFAULT_TRESO_REGLAGES,
    manuels: [],
    ajustements: {},
  };
  const ctx = buildTresoContext(TODAY);
  const model = buildTresoModel([e], ctx);
  const res = runScenario(model, model.baseFlux, scenarioParams("base", DEFAULT_TRESO_REGLAGES), {
    MESELEC: DEFAULT_TRESO_REGLAGES,
  });
  const parCategorie = new Map<string, number>();
  for (const f of res.flux) {
    if (f.date < ctx.today) continue;
    const v = f.sens === "entree" ? f.montant : -f.montant;
    parCategorie.set(f.categorie, (parCategorie.get(f.categorie) ?? 0) + v);
  }
  return { model, res, parCategorie };
}

/** Avances Factor déjà encaissées (factorCollected seed) hors prévisionnel. */
const ATTENDU: Record<string, number> = {
  apport: 56000,
  charges_sociales: -170284.23,
  fournisseurs: -220747.75,
  leasing: -25818.79,
  loyer: -39540,
  prive: 4777.08,
  salaires: -409047.9,
  sous_traitance: 473634.67,
  tva: -8407.28,
};

export const tests = {
  "totaux à venir par catégorie inchangés"() {
    const { parCategorie } = calcul();
    assert.deepEqual([...parCategorie.keys()].sort(), Object.keys(ATTENDU).sort());
    for (const [cat, v] of Object.entries(ATTENDU)) procheDe(parCategorie.get(cat) ?? 0, v, cat);
  },
  "point bas inchangé"() {
    const { res } = calcul();
    assert.equal(res.timeline.pointBas?.date, "2027-11-15");
    procheDe(res.timeline.pointBas?.solde ?? 0, -338930.82, "point bas");
  },
  "solde d'ouverture repris tel quel"() {
    const { model } = calcul();
    procheDe(model.ouverture, 736, "ouverture");
  },
  "aucun flux en double"() {
    const { res } = calcul();
    const ids = res.flux.map((f) => f.id);
    assert.equal(new Set(ids).size, ids.length);
  },
};
