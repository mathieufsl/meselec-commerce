/** Préréglages de plage de dates (émission factures), style Suivi PeriodePicker. */

import {
  addDaysIso,
  addMonthsIso,
  isoToday,
  monthEndIso,
  monthStartIso,
} from "@/finance/lib/treso/dates";

export type DatePeriodPresetId =
  | "exercice_courant"
  | "exercice_precedent"
  | "mois_en_cours"
  | "7_derniers_jours"
  | "mois_dernier"
  | "annee_en_cours"
  | "annee_derniere"
  | "personnalisee";

export type DatePeriodRange = { from: string; to: string };

export type FiscalYearBounds = {
  fiscalYearStart?: string | null;
  fiscalYearEnd?: string | null;
};

const YM = /^\d{4}-\d{2}$/;

function shiftYearMonth(ym: string, years: number): string {
  const y = Number(ym.slice(0, 4)) + years;
  return `${y}-${ym.slice(5, 7)}`;
}

/** Plage jour ISO pour un exercice YYYY-MM → YYYY-MM. */
export function fiscalYearDayRange(startYm: string, endYm: string): DatePeriodRange | null {
  if (!YM.test(startYm) || !YM.test(endYm) || startYm > endYm) return null;
  return {
    from: monthStartIso(`${startYm}-01`),
    to: monthEndIso(`${endYm}-01`),
  };
}

export function resolveFiscalYearRange(
  settings: FiscalYearBounds | null | undefined,
  which: "courant" | "precedent",
  today = isoToday(),
): DatePeriodRange {
  const start = settings?.fiscalYearStart?.trim();
  const end = settings?.fiscalYearEnd?.trim();
  const configured = start && end ? fiscalYearDayRange(start, end) : null;
  if (configured) {
    if (which === "courant") return configured;
    return {
      from: shiftYearMonth(configured.from.slice(0, 7), -1) + "-01",
      to: monthEndIso(`${shiftYearMonth(configured.to.slice(0, 7), -1)}-01`),
    };
  }
  const y = Number(today.slice(0, 4));
  const year = which === "courant" ? y : y - 1;
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  };
}

export function fmtPeriodDdMmYyyy(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function formatPeriodLabel(from: string, to: string): string {
  return `${fmtPeriodDdMmYyyy(from)} - ${fmtPeriodDdMmYyyy(to)}`;
}

type PresetDef = {
  id: Exclude<DatePeriodPresetId, "personnalisee">;
  label: string;
  subLabel?: (ctx: { today: string; settings?: FiscalYearBounds | null | undefined }) => string;
  range: (ctx: {
    today: string;
    settings?: FiscalYearBounds | null | undefined;
  }) => DatePeriodRange;
};

const PRESETS: PresetDef[] = [
  {
    id: "exercice_courant",
    label: "Exercice courant",
    subLabel: (ctx) => {
      const r = resolveFiscalYearRange(ctx.settings, "courant", ctx.today);
      return formatPeriodLabel(r.from, r.to);
    },
    range: (ctx) => resolveFiscalYearRange(ctx.settings, "courant", ctx.today),
  },
  {
    id: "exercice_precedent",
    label: "Exercice précédent",
    subLabel: (ctx) => {
      const r = resolveFiscalYearRange(ctx.settings, "precedent", ctx.today);
      return formatPeriodLabel(r.from, r.to);
    },
    range: (ctx) => resolveFiscalYearRange(ctx.settings, "precedent", ctx.today),
  },
  {
    id: "mois_en_cours",
    label: "Mois en cours",
    range: ({ today }) => ({
      from: monthStartIso(today),
      to: monthEndIso(today),
    }),
  },
  {
    id: "7_derniers_jours",
    label: "7 derniers jours",
    range: ({ today }) => ({
      from: addDaysIso(today, -6),
      to: today,
    }),
  },
  {
    id: "mois_dernier",
    label: "Mois dernier",
    range: ({ today }) => {
      const prev = addMonthsIso(monthStartIso(today), -1, 1);
      return { from: monthStartIso(prev), to: monthEndIso(prev) };
    },
  },
  {
    id: "annee_en_cours",
    label: "Année en cours",
    range: ({ today }) => ({
      from: `${today.slice(0, 4)}-01-01`,
      to: today,
    }),
  },
  {
    id: "annee_derniere",
    label: "Année dernière",
    range: ({ today }) => {
      const y = Number(today.slice(0, 4)) - 1;
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    },
  },
];

export const DATE_PERIOD_PRESET_OPTIONS: Array<{
  id: DatePeriodPresetId;
  label: string;
}> = [
  ...PRESETS.map((p) => ({ id: p.id as DatePeriodPresetId, label: p.label })),
  { id: "personnalisee", label: "Date personnalisée" },
];

export function periodPresetRange(
  id: Exclude<DatePeriodPresetId, "personnalisee">,
  settings?: FiscalYearBounds | null,
  today = isoToday(),
): DatePeriodRange {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return { from: today, to: today };
  return preset.range({ today, settings });
}

export function periodPresetSubLabel(
  id: Exclude<DatePeriodPresetId, "personnalisee">,
  settings?: FiscalYearBounds | null,
  today = isoToday(),
): string | undefined {
  return PRESETS.find((p) => p.id === id)?.subLabel?.({ today, settings });
}

export function detectPeriodPreset(
  from: string | undefined,
  to: string | undefined,
  settings?: FiscalYearBounds | null,
  today = isoToday(),
): DatePeriodPresetId {
  if (!from || !to) return "personnalisee";
  for (const preset of PRESETS) {
    const r = preset.range({ today, settings });
    if (r.from === from && r.to === to) return preset.id;
  }
  return "personnalisee";
}
