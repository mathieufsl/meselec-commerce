import {
  mapSuiviPayrollLines,
  mergeSuiviPayrollLines,
  type SuiviMasseSalariale,
} from "@/finance/lib/suiviPayroll";
import type { PayrollLine } from "@/finance/lib/dafTypes";
import { assert, procheDe } from "./assert";

/** Payload aligné sur Bader MESTARI (captures RH / Finance Nov 2026). */
function payloadBader(overrides?: Partial<SuiviMasseSalariale>): SuiviMasseSalariale {
  return {
    months: ["2026-09", "2026-10", "2026-11"],
    coef_charge: 1.7,
    employes: [
      {
        employe_id: "bader",
        nom: "MESTARI",
        prenom: "Bader",
        poste: "Monteur Electricien",
        secteur: "EP",
        actif: true,
        salaire_net: 2100,
        mois: [
          {
            mois: "2026-09",
            net: 1814,
            charge: Math.round(1814 * 1.7 * 100) / 100,
            net_manuel: false,
            charge_manuel: false,
            jours_ouvres: 22,
            jours_travailles: 19,
          },
          {
            mois: "2026-10",
            net: 1241,
            charge: Math.round(1241 * 1.7 * 100) / 100,
            net_manuel: false,
            charge_manuel: false,
            jours_ouvres: 22,
            jours_travailles: 13,
          },
          {
            mois: "2026-11",
            net: 2100,
            charge: 3570,
            net_manuel: false,
            charge_manuel: false,
            jours_ouvres: 21,
            jours_travailles: 0,
          },
        ],
      },
    ],
    ...overrides,
  };
}

export const tests = {
  "mapSuiviPayrollLines : Net / mois = théorique, colonnes mois = nets calculés Suivi"() {
    const [line] = mapSuiviPayrollLines(payloadBader());
    assert.equal(line?.fullName, "Bader MESTARI");
    assert.equal(line?.source, "suivi");
    procheDe(line?.netMonthly ?? 0, 2100, "net théorique");
    procheDe(line?.monthly?.["2026-09"] ?? 0, 1814, "sept net");
    procheDe(line?.monthly?.["2026-10"] ?? 0, 1241, "oct net");
    procheDe(line?.monthly?.["2026-11"] ?? 0, 2100, "nov theo (sans présence)");
  },

  "mapSuiviPayrollLines : ne replie pas le theo sur un mois absent du payload employé"() {
    const payload = payloadBader({
      months: ["2026-09", "2026-10", "2026-11", "2026-12"],
      employes: [
        {
          employe_id: "bader",
          nom: "MESTARI",
          prenom: "Bader",
          poste: "Monteur Electricien",
          secteur: "EP",
          actif: true,
          salaire_net: 2100,
          mois: [
            {
              mois: "2026-10",
              net: 1241,
              charge: 2109.7,
              net_manuel: false,
              charge_manuel: false,
            },
          ],
        },
      ],
    });
    const [line] = mapSuiviPayrollLines(payload);
    procheDe(line?.monthly?.["2026-10"] ?? 0, 1241, "oct");
    assert.equal(line?.monthly?.["2026-12"], 0);
  },

  "mapSuiviPayrollLines : charges = chargé − net (pas le theo plat)"() {
    const [line] = mapSuiviPayrollLines(payloadBader());
    procheDe(
      line?.chargesMonthly?.["2026-10"] ?? 0,
      Math.round(1241 * 0.7 * 100) / 100,
      "charges oct",
    );
  },

  "mergeSuiviPayrollLines : conserve les saisies manuelles et remplace le Suivi"() {
    const manual: PayrollLine = {
      id: "manual-1",
      fullName: "Nouvel employé",
      category: "Junior",
      sector: "EP",
      status: "Actif",
      netMonthly: 1800,
      active: true,
    };
    const staleSuivi: PayrollLine = {
      id: "suivi:old",
      fullName: "Ancien Suivi",
      category: "",
      sector: "",
      status: "Actif",
      netMonthly: 1,
      source: "suivi",
      active: true,
    };
    const suivi = mapSuiviPayrollLines(payloadBader());
    const merged = mergeSuiviPayrollLines([manual, staleSuivi], suivi);
    assert.equal(merged[0]?.id, "manual-1");
    assert.equal(merged[0]?.netMonthly, 1800);
    assert.equal(merged.length, 1 + suivi.length);
    assert.ok(merged.every((l) => l.id !== "suivi:old"));
    assert.equal(merged[1]?.source, "suivi");
  },
};
