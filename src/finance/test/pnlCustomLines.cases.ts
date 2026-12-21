import { buildPnLReport, isPnlCustomLineId } from "@/finance/lib/pnlEngine";
import { assert, procheDe } from "./assert";

export const tests = {
  "id custom:… reconnu"() {
    assert.equal(isPnlCustomLineId("custom:abc"), true);
    assert.equal(isPnlCustomLineId("p706000"), false);
  },

  "ligne hors mapping apparaît et grossit le total produits forecast"() {
    const months = ["2026-11", "2026-12"];
    const baseline = buildPnLReport({}, months, {});
    const baseProduits = baseline.kpis.produitsPlanned;

    const customId = "custom:test-prod";
    const withCustom = buildPnLReport(
      {},
      months,
      { [customId]: { "2026-11": 10_000, "2026-12": 5_000 } },
      [{ id: customId, label: "Pipeline hors mapping", section: "produits" }],
    );

    const row = withCustom.lines.find((l) => l.id === customId);
    assert.ok(row, "ligne visible");
    procheDe(row!.planned["2026-11"] ?? 0, 10_000, "nov");
    procheDe(row!.planned["2026-12"] ?? 0, 5_000, "déc");
    procheDe(withCustom.kpis.produitsPlanned, baseProduits + 15_000, "KPI produits + custom");
  },

  "n° de compte custom accroche le réalisé trial balance"() {
    const months = ["2026-11"];
    const customId = "custom:test-charge";
    const report = buildPnLReport(
      {
        "2026-11": [
          {
            number: "628900000",
            formatted_number: "628900000",
            label: "Frais divers",
            debits: "2500",
            credits: "0",
          },
        ],
      },
      months,
      {},
      [
        {
          id: customId,
          label: "Frais divers",
          section: "charges",
          accountNumber: "628900000",
        },
      ],
    );
    const row = report.lines.find((l) => l.id === customId);
    procheDe(row?.realised["2026-11"] ?? 0, 2500, "réalisé custom");
  },
};
