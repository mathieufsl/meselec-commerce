/** Avance factor reçue → plus d'avance dans le prévisionnel, seulement la retenue. */
import type { ClientInvoice } from "@/finance/lib/dafTypes";
import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import {
  buildEntiteFlux,
  buildTresoContext,
  restantApresAvanceFactor,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const TODAY = "2026-11-03";
const r = {
  ...DEFAULT_TRESO_REGLAGES,
  affacturageQuotite: 0.8,
  affacturageCommission: 0.014,
  affacturageFraisFixes: 0,
  affacturageLiberationJours: 30,
  affacturageVersement: "echeance" as const,
  clientsAffactures: ["EDF"] as unknown as Record<string, boolean>,
};

function inv(partial: Partial<ClientInvoice> & Pick<ClientInvoice, "id">): ClientInvoice {
  return {
    client: "EDF business services",
    number: "F20261022307",
    date: "2026-10-22",
    dueDate: "2026-12-31",
    amountTtc: 10_661.58,
    remainingAmountTtc: 10_661.58,
    status: "en_retard",
    ...partial,
  };
}

function fluxPour(storePatch: Partial<ReturnType<typeof defaultStoreForCode>>) {
  const base = defaultStoreForCode("MESELEC");
  const e: EntiteInput = {
    code: "MESELEC",
    store: { ...base, ...storePatch, clientInvoices: storePatch.clientInvoices ?? [] },
    reglages: r,
    manuels: [],
    ajustements: {},
  };
  return buildEntiteFlux(e, buildTresoContext(TODAY)).filter(
    (f) => f.source === "facture_client" || f.source === "retenue" || f.categorie === "affacturage",
  );
}

export const tests = {
  "restantApresAvanceFactor : override → retenue 20 %"() {
    const total = 10_661.58;
    const out = restantApresAvanceFactor(inv({ id: "1" }), total, total, r, true);
    procheDe(out, total * 0.2, "retenue");
  },

  "restantApresAvanceFactor : sans avance → inchangé"() {
    const total = 10_661.58;
    const out = restantApresAvanceFactor(inv({ id: "1" }), total, total, r, false);
    procheDe(out, total, "plein");
  },

  "override avanceFactorRecue : plus d'avance Factor, seulement libération"() {
    const invoice = inv({ id: "edf-1", factored: true });
    const flux = fluxPour({
      clientInvoices: [invoice],
      clientInvoiceOverrides: { "edf-1": { avanceFactorRecue: true, modeEncaissement: "factor" } },
    });
    const avances = flux.filter((f) => f.categorie === "affacturage");
    const liberations = flux.filter(
      (f) => f.id.endsWith(":gar") || /libération retenue/i.test(f.libelle),
    );
    assert.equal(avances.length, 0, "aucune avance prévue");
    assert.equal(liberations.length, 1, "une libération");
    procheDe(liberations[0]!.montant, 10_661.58 * 0.2, "montant retenue");
  },

  "sans override : avance 80 % + libération 20 %"() {
    const invoice = inv({ id: "edf-2", factored: true });
    const flux = fluxPour({ clientInvoices: [invoice] });
    const avances = flux.filter((f) => f.categorie === "affacturage");
    const liberations = flux.filter((f) => /libération retenue/i.test(f.libelle));
    assert.equal(avances.length, 1);
    assert.equal(liberations.length, 1);
    // Net d'une commission 1,4 %
    procheDe(avances[0]!.montant, 10_661.58 * 0.8 - 10_661.58 * 0.014, "avance nette");
    procheDe(liberations[0]!.montant, 10_661.58 * 0.2, "retenue");
  },

  "factorCollected ≥ 85 % de l'avance → plus d'avance même sans case"() {
    const invoice = inv({
      id: "edf-3",
      factored: true,
      factorCollected: 8_529.26,
      remainingAmountTtc: 10_661.58,
    });
    const flux = fluxPour({ clientInvoices: [invoice] });
    assert.equal(
      flux.filter((f) => f.categorie === "affacturage").length,
      0,
      "avance déjà collectée",
    );
    const liberations = flux.filter((f) => /libération retenue/i.test(f.libelle));
    assert.equal(liberations.length, 1);
    procheDe(liberations[0]!.montant, 10_661.58 * 0.2, "retenue");
  },

  "dépôt factor le 3 nov. → avance à J+2 (5 nov.), pas à l'échéance 31 déc."() {
    const invoice = inv({ id: "edf-depot", factored: true });
    const flux = fluxPour({
      clientInvoices: [invoice],
      clientInvoiceOverrides: {
        "edf-depot": { depotFactorLe: "2026-11-03", modeEncaissement: "factor" },
      },
    });
    const avances = flux.filter((f) => f.categorie === "affacturage");
    assert.equal(avances.length, 1);
    assert.equal(avances[0]!.date, "2026-11-05");
  },
};
