import {
  TRESO_ALIGNEMENT_CASH_IDS,
  TRESO_ALIGNEMENT_DECAISSEMENTS,
  TRESO_ALIGNEMENT_SUPPRIMER_IDS,
} from "@/finance/data/tresoAlignementDecaissements";
import {
  deleteManuel,
  getTresoEntite,
  mergeForecastManuels,
  saveManuel,
  setManuelEnveloppe,
} from "@/finance/lib/treso/tresoStore";

export type AlignementChange = {
  kind: "ajoute" | "maj" | "supprime" | "rms" | "dedupe";
  label: string;
  detail: string;
};

/** Manuels libres qui doublonnent une ligne `align:` (même intention Excel). */
const DEDUPE_LIBRES: Array<{
  alignId: string;
  test: (libelle: string, montantHt: number) => boolean;
  label: string;
}> = [
  {
    alignId: "align:MESELEC:rms:2026-12",
    test: (l) => /rms\s*energies/i.test(l),
    label: "Honoraires RMS ENERGIES",
  },
  {
    alignId: "align:MESELEC:elexiyom:2026-12",
    test: (l) => /elexiyom/i.test(l),
    label: "ELEXIYOM 2",
  },
  {
    alignId: "align:MESELEC:boulben:2026-12",
    test: (l, ht) => /eurl\s*boulben|boulben\s*\(déc|boulben\s*\(presta/i.test(l) || ( /boulben/i.test(l) && Math.abs(ht - 6_900) < 1),
    label: "EURL Boulben",
  },
  {
    alignId: "align:MESELEC:ndf:2026-12",
    test: (l) => /notes?\s*de\s*frais/i.test(l),
    label: "Notes de frais",
  },
  {
    alignId: "align:MESELEC:apporteur:colombes:2026-12",
    test: (l) => /apporteur.*colombes/i.test(l),
    label: "Apporteur Colombes",
  },
  {
    alignId: "align:MESELEC:apporteur:rex:2026-12",
    test: (l) => /apporteur.*rex/i.test(l),
    label: "Apporteur REX",
  },
  {
    alignId: "align:MESELEC:sal-ext:mohammed:2026-12",
    test: (l) => /salaire\s*externe.*mohammed|said\s*rahmani/i.test(l),
    label: "Salaire externe Mohammed",
  },
  {
    alignId: "align:MESELEC:sal-ext:boulben:2026-12",
    test: (l, ht) => /salaire\s*externe.*(?:arnaud\s*)?boulben/i.test(l) && Math.abs(ht - 1_000) < 1,
    label: "Salaire externe Arnaud",
  },
  {
    alignId: "align:MESELEC:sal-ext:cisse:2026-12",
    test: (l) => /salaire\s*externe.*cisse/i.test(l),
    label: "Salaire externe Cisse",
  },
];

/**
 * Applique l'alignement Excel ∩ App (reste à payer Nov/Déc).
 * Idempotent : safe à rappeler au chargement de Gestion tréso.
 */
export function applyDecaissementAlignement(code = "MESELEC"): AlignementChange[] {
  const changes: AlignementChange[] = [];
  const before = new Map(getTresoEntite(code).manuels.map((m) => [m.id, m]));

  for (const id of TRESO_ALIGNEMENT_SUPPRIMER_IDS) {
    if (!before.has(id)) continue;
    const prev = before.get(id)!;
    deleteManuel(code, id);
    changes.push({
      kind: "supprime",
      label: prev.libelle,
      detail: `Ancienne ligne retirée (${Math.round(prev.montantHt * (1 + prev.tauxTva))} € TTC)`,
    });
  }

  const { added, updated } = mergeForecastManuels(
    TRESO_ALIGNEMENT_DECAISSEMENTS.filter((m) => m.societeCode === code),
  );
  const after = new Map(getTresoEntite(code).manuels.map((m) => [m.id, m]));
  for (const m of TRESO_ALIGNEMENT_DECAISSEMENTS) {
    if (m.societeCode !== code) continue;
    const ttc = Math.round(m.montantHt * (1 + m.tauxTva));
    if (!before.has(m.id)) {
      changes.push({
        kind: "ajoute",
        label: m.libelle,
        detail: `${m.date} · ${ttc.toLocaleString("fr-FR")} € TTC`,
      });
    } else if (after.get(m.id)) {
      const prev = before.get(m.id)!;
      if (
        prev.montantHt !== m.montantHt ||
        prev.date !== m.date ||
        prev.statut !== m.statut
      ) {
        changes.push({
          kind: "maj",
          label: m.libelle,
          detail: `${prev.statut}/${Math.round(prev.montantHt * (1 + prev.tauxTva)).toLocaleString("fr-FR")} → ${m.statut}/${ttc.toLocaleString("fr-FR")} €`,
        });
      }
    }
  }

  // Force hors enveloppe : un override cloud `enveloppes[id]=true` remange le cash.
  const envMap = getTresoEntite(code).reglages.enveloppes ?? {};
  for (const id of TRESO_ALIGNEMENT_CASH_IDS) {
    if (envMap[id] !== true) continue;
    setManuelEnveloppe(code, id, false);
    changes.push({
      kind: "maj",
      label: id.replace(/^align:MESELEC:/, ""),
      detail: "forcé hors enveloppe (cash Excel)",
    });
  }
  void updated;

  // RMS historique → align certain 50 k€ (puis déduplique le libre).
  for (const m of [...getTresoEntite(code).manuels]) {
    if (m.id.startsWith("align:")) continue;
    if (!/rms\s*energies/i.test(m.libelle)) continue;
    const prevTtc = Math.round(m.montantHt * (1 + m.tauxTva));
    if (getTresoEntite(code).manuels.some((x) => x.id === "align:MESELEC:rms:2026-12")) {
      deleteManuel(code, m.id);
      changes.push({
        kind: "rms",
        label: "Honoraires RMS ENERGIES",
        detail: `Libre ${prevTtc.toLocaleString("fr-FR")} € retiré → align certain 50 000 €`,
      });
    } else {
      saveManuel({
        ...m,
        montantHt: 50_000,
        tauxTva: 0,
        libelle: m.libelle.includes("RMS") ? m.libelle : "Honoraires - RMS ENERGIES (déc)",
        date: m.date.startsWith("2026-12") ? m.date : "2026-12-31",
        statut: m.statut === "realise" ? m.statut : "certain",
      });
      changes.push({
        kind: "rms",
        label: "Honoraires RMS ENERGIES",
        detail: `${prevTtc.toLocaleString("fr-FR")} → 50 000 € certain`,
      });
    }
  }

  // Déduplique seulement si la ligne align: est bien présente APRÈS merge.
  for (const rule of DEDUPE_LIBRES) {
    if (!getTresoEntite(code).manuels.some((m) => m.id === rule.alignId)) continue;
    for (const m of getTresoEntite(code).manuels) {
      if (m.id.startsWith("align:")) continue;
      if (m.societeCode !== code) continue;
      // Sal. ext. nov : ne dédupliquer que si même mois que l'align ciblé.
      if (rule.alignId.includes(":2026-12") && !m.date.startsWith("2026-12")) continue;
      if (rule.alignId.includes(":2026-11") && !m.date.startsWith("2026-11")) continue;
      if (!rule.test(m.libelle, m.montantHt)) continue;
      const ttc = Math.round(m.montantHt * (1 + m.tauxTva));
      deleteManuel(code, m.id);
      changes.push({
        kind: "dedupe",
        label: rule.label,
        detail: `Doublon libre retiré (${ttc.toLocaleString("fr-FR")} €) → ${rule.alignId}`,
      });
    }
  }

  // Sal. ext. novembre : dédup séparée (align nov).
  for (const rule of [
    {
      alignId: "align:MESELEC:sal-ext:mohammed:2026-11",
      test: (l: string) => /salaire\s*externe.*mohammed|said\s*rahmani/i.test(l),
      label: "Salaire externe Mohammed (nov)",
    },
    {
      alignId: "align:MESELEC:sal-ext:boulben:2026-11",
      test: (l: string, ht: number) =>
        /salaire\s*externe.*(?:arnaud\s*)?boulben/i.test(l) && Math.abs(ht - 1_000) < 1,
      label: "Salaire externe Arnaud (nov)",
    },
  ]) {
    if (!getTresoEntite(code).manuels.some((m) => m.id === rule.alignId)) continue;
    for (const m of getTresoEntite(code).manuels) {
      if (m.id.startsWith("align:") || !m.date.startsWith("2026-11")) continue;
      if (!rule.test(m.libelle, m.montantHt)) continue;
      const ttc = Math.round(m.montantHt * (1 + m.tauxTva));
      deleteManuel(code, m.id);
      changes.push({
        kind: "dedupe",
        label: rule.label,
        detail: `Doublon libre retiré (${ttc.toLocaleString("fr-FR")} €)`,
      });
    }
  }

  void added;
  return changes;
}
