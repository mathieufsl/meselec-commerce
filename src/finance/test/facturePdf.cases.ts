import { matchFacturePourPdf } from "@/finance/lib/treso/facturePdf";
import { assert } from "./assert";

const mai = {
  id: "local-mai",
  pennylaneId: "pl-mai",
  number: "MES-2026001",
  date: "2026-05-25",
};
const oct = {
  id: "local-oct",
  pennylaneId: "pl-oct",
  number: "MES-2026001", // même n° réutilisé / collision
  date: "2026-10-07",
};

export const tests = {
  "même numéro : le PDF suit l'id du flux, pas la première facture de la liste"() {
    const list = [mai, oct];
    const raw = "si:MESELEC:pl-oct";
    const hit = matchFacturePourPdf(list, "MESELEC", "si", raw, "pl-oct", "MES-2026001");
    assert.equal(hit?.pennylaneId, "pl-oct");
  },

  "sans id : repli sur le numéro"() {
    const hit = matchFacturePourPdf(
      [mai, oct],
      "MESELEC",
      "si",
      "si:MESELEC:inconnu",
      "inconnu",
      "MES-2026001",
    );
    assert.equal(hit?.pennylaneId, "pl-mai");
  },
};
