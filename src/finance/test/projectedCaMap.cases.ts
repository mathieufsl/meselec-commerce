import { mapProjectedCaSnapshot } from "@/finance/lib/projectedCa";
import { assert } from "./assert";

const row = (partial: Record<string, unknown>) => ({
  id: "r1",
  projectId: "p1",
  projectLabel: "Chantier A",
  client: "ACME",
  lieu: null,
  secteur: null,
  statutProjet: "en_cours",
  rowType: "projete",
  total: 12_000,
  ...partial,
});

function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const tests = {
  "préfère le mois courant avec lignes"() {
    const current = monthKey();
    const other = monthKey(new Date(Date.UTC(2099, 0, 1)));
    const snap = mapProjectedCaSnapshot([
      { month_key: other, rows: [row({ total: 1 })], refreshed_at: "2099-01-01T00:00:00Z" },
      {
        month_key: current,
        rows: [row({ total: 12_000 })],
        refreshed_at: "2026-11-04T10:00:00Z",
      },
    ]);
    assert.equal(snap?.monthKey, current);
    assert.equal(snap?.rows[0]?.total, 12_000);
  },

  "utilise draft_rows si rows vides (avant Valider le mois)"() {
    const current = monthKey();
    const snap = mapProjectedCaSnapshot([
      {
        month_key: current,
        rows: [],
        draft_rows: [row({ total: 85_391 })],
        refreshed_at: "2026-11-04T10:38:00Z",
      },
    ]);
    assert.equal(snap?.monthKey, current);
    assert.equal(snap?.rows.length, 1);
    assert.equal(snap?.rows[0]?.total, 85_391);
  },

  "préfère draft_rows même si rows officielles non vides (Actualiser après validation)"() {
    const current = monthKey();
    const snap = mapProjectedCaSnapshot([
      {
        month_key: current,
        rows: [row({ total: 144_652 })],
        draft_rows: [row({ total: 85_391 })],
        refreshed_at: "2026-11-10T22:00:00Z",
      },
    ]);
    assert.equal(snap?.rows[0]?.total, 85_391);
  },

  "payload vide → null"() {
    assert.equal(mapProjectedCaSnapshot([]), null);
    assert.equal(mapProjectedCaSnapshot(null), null);
  },
};
