import type { BankTransaction, ClientInvoice } from "@/finance/lib/dafTypes";
import {
  avanceFactorTheoriqueNette,
  meilleurVirementFactor,
} from "@/finance/lib/treso/avanceFactorBanque";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

const inv = {
  id: "axi",
  client: "AXIMUM",
  number: "F20261112329",
  amountTtc: 17_271.18,
  date: "2026-11-12",
  dueDate: "2026-12-31",
} as ClientInvoice;

export const tests = {
  "avance nette ≈ 80 % − commission"() {
    const n = avanceFactorTheoriqueNette(inv, DEFAULT_TRESO_REGLAGES);
    // 17271.18 * (0.8 - 0.014) = 13574.95
    procheDe(n, 13_574.95, "avance nette");
  },

  "trouve le virement factor par montant + libellé"() {
    const bank: BankTransaction[] = [
      {
        id: "tx1",
        date: "2026-11-14",
        amount: 13_575,
        label: "VIR FACTOR AXIMUM F20261112329",
      },
      {
        id: "tx2",
        date: "2026-11-15",
        amount: 5_000,
        label: "VIR CLIENT AUTRE",
      },
    ];
    const hit = meilleurVirementFactor(inv, bank, {
      reglages: DEFAULT_TRESO_REGLAGES,
      today: "2026-11-27",
    });
    assert.ok(hit);
    assert.equal(hit!.txId, "tx1");
  },
};
