import type { ClientInvoice } from "@/finance/lib/dafTypes";
import { mergeClientInvoicesPreservingFactor } from "@/finance/lib/syncErpCache";
import { assert } from "./assert";

function inv(partial: Partial<ClientInvoice> & Pick<ClientInvoice, "id">): ClientInvoice {
  return {
    client: "ACME",
    number: "F-1",
    amountTtc: 10_000,
    ...partial,
  };
}

export const tests = {
  "conserve factored + factorCollected après sync Pennylane"() {
    const previous = [
      inv({
        id: "MESELEC:42",
        pennylaneId: "42",
        societeCode: "MESELEC",
        factored: true,
        factorCollected: 8_000,
        chantierCode: "CH-1",
      }),
    ];
    const incoming = [
      inv({
        id: "42",
        pennylaneId: "42",
        societeCode: "MESELEC",
        status: "paye_partiel",
        remainingAmountTtc: 2_000,
      }),
    ];
    const { invoices, factorClientNames } = mergeClientInvoicesPreservingFactor(
      previous,
      incoming,
      "MESELEC",
    );
    assert.equal(invoices.length, 1);
    assert.equal(invoices[0]!.factored, true);
    assert.equal(invoices[0]!.factorCollected, 8_000);
    assert.equal(invoices[0]!.chantierCode, "CH-1");
    assert.equal(invoices[0]!.remainingAmountTtc, 2_000);
    assert.deepEqual(factorClientNames, ["ACME"]);
  },

  "n'invente pas factor si absent du précédent"() {
    const { invoices, factorClientNames } = mergeClientInvoicesPreservingFactor(
      [inv({ id: "1", factored: false })],
      [inv({ id: "1", status: "en_retard" })],
    );
    assert.equal(Boolean(invoices[0]!.factored), false);
    assert.equal(factorClientNames.length, 0);
  },
};
