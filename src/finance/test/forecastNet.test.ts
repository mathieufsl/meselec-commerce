import { forecastNetForMonth } from "@/finance/lib/socialEngine";
import type { PayrollLine } from "@/finance/lib/dafTypes";
import { assert } from "./assert";

function line(patch: Partial<PayrollLine>): PayrollLine {
  return {
    id: "m1",
    fullName: "Soukaina Cherite",
    category: "Junior",
    sector: "BO",
    status: "Actif",
    netMonthly: 1200,
    active: true,
    ...patch,
  };
}

export const tests = {
  "manuel : netMonthly si aucun override mois"() {
    assert.equal(forecastNetForMonth(line({}), "2026-10"), 1200);
  },

  "manuel : override YYYY-MM prioritaire sur netMonthly"() {
    assert.equal(
      forecastNetForMonth(line({ monthly: { "2026-10": 1500 } }), "2026-10"),
      1500,
    );
    assert.equal(
      forecastNetForMonth(line({ monthly: { "2026-10": 1500 } }), "2026-11"),
      1200,
    );
  },

  "manuel : seed legacy tout à 0 ignoré (repli netMonthly)"() {
    assert.equal(
      forecastNetForMonth(
        line({
          monthly: { "2026-10": 0, "2026-11": 0, "2026-12": 0 },
        }),
        "2026-10",
      ),
      1200,
    );
  },

  "manuel : colonne Excel F utilisée si présente"() {
    assert.equal(
      forecastNetForMonth(line({ monthly: { "Oct F": 1300 } }), "2026-10"),
      1300,
    );
  },

  "suivi : clé YYYY-MM, sinon netMonthly"() {
    assert.equal(
      forecastNetForMonth(
        line({ source: "suivi", monthly: { "2026-10": 2100 }, netMonthly: 2000 }),
        "2026-10",
      ),
      2100,
    );
    assert.equal(
      forecastNetForMonth(
        line({ source: "suivi", monthly: { "2026-09": 2100 }, netMonthly: 2000 }),
        "2026-10",
      ),
      2000,
    );
  },
};
