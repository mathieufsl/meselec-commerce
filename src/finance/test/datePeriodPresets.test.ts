import {
  detectPeriodPreset,
  periodPresetRange,
  resolveFiscalYearRange,
} from "@/finance/lib/datePeriodPresets";
import { invoiceMatchesClientsFilter } from "@/finance/lib/invoiceStatus";
import { assert } from "./assert";

export const tests = {
  "exercice courant utilise les réglages fiscaux"() {
    const r = resolveFiscalYearRange(
      { fiscalYearStart: "2025-04", fiscalYearEnd: "2026-03" },
      "courant",
      "2026-02-10",
    );
    assert.equal(r.from, "2025-04-01");
    assert.equal(r.to, "2026-03-31");
  },

  "exercice précédent décale d'un an"() {
    const r = resolveFiscalYearRange(
      { fiscalYearStart: "2025-04", fiscalYearEnd: "2026-03" },
      "precedent",
      "2026-02-10",
    );
    assert.equal(r.from, "2024-04-01");
    assert.equal(r.to, "2025-03-31");
  },

  "sans réglages, exercice = année civile"() {
    const r = resolveFiscalYearRange(null, "courant", "2026-11-03");
    assert.equal(r.from, "2026-01-01");
    assert.equal(r.to, "2026-12-31");
  },

  "mois en cours et détection de preset"() {
    const settings = { fiscalYearStart: "2026-01", fiscalYearEnd: "2026-12" };
    const mois = periodPresetRange("mois_en_cours", settings, "2026-11-03");
    assert.equal(mois.from, "2026-11-01");
    assert.equal(mois.to, "2026-11-30");
    assert.equal(
      detectPeriodPreset(mois.from, mois.to, settings, "2026-11-03"),
      "mois_en_cours",
    );
  },

  "filtre issuedFrom/issuedTo sur date d'émission"() {
    const inv = { client: "ERI", date: "2026-02-13", dueDate: "2026-03-30" };
    assert.equal(
      invoiceMatchesClientsFilter(inv, { issuedFrom: "2026-02-01", issuedTo: "2026-02-28" }),
      true,
    );
    assert.equal(
      invoiceMatchesClientsFilter(inv, { issuedFrom: "2026-03-01", issuedTo: "2026-03-31" }),
      false,
    );
    assert.equal(
      invoiceMatchesClientsFilter(inv, { dueFrom: "2026-03-01", dueTo: "2026-03-31" }),
      true,
    );
  },
};
