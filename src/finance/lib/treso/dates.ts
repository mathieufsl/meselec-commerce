/** Dates ISO « YYYY-MM-DD » manipulées en UTC (pas de décalage d'heure d'été). */

const DAY_MS = 86_400_000;

export function isoToday(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function isoToUtc(iso: string): number {
  const [y = 1970, m = 1, d = 1] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function utcToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
  return utcToIso(isoToUtc(iso) + days * DAY_MS);
}

export function diffDays(a: string, b: string): number {
  return Math.round((isoToUtc(a) - isoToUtc(b)) / DAY_MS);
}

/** Ajoute des mois en bornant le jour (31 janv. + 1 mois → 28/29 févr.). */
export function addMonthsIso(iso: string, months: number, day?: number): string {
  const [y = 1970, m = 1, d = 1] = iso.slice(0, 10).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day ?? d, last));
  return utcToIso(target.getTime());
}

export function monthStartIso(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function monthEndIso(iso: string): string {
  return addDaysIso(addMonthsIso(monthStartIso(iso), 1, 1), -1);
}

export function isValidIso(v: string | undefined | null): v is string {
  return Boolean(v && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(isoToUtc(v)));
}

export function maxIso(a: string, b: string): string {
  return a > b ? a : b;
}

export function fmtJour(iso: string): string {
  return new Date(isoToUtc(iso)).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** « Mercredi 11 novembre 2026 ». */
export function fmtJourSemaine(iso: string): string {
  const s = new Date(isoToUtc(iso)).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtJourCourt(iso: string): string {
  return new Date(isoToUtc(iso)).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function fmtMois(iso: string): string {
  return new Date(isoToUtc(iso))
    .toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" })
    .replace(".", "");
}

export function mondayIso(iso: string): string {
  const jour = new Date(isoToUtc(iso)).getUTCDay();
  return addDaysIso(iso, -((jour + 6) % 7));
}

export function prochainJourOuvre(iso: string): string {
  let d = addDaysIso(iso, 1);
  while ([0, 6].includes(new Date(isoToUtc(d)).getUTCDay())) d = addDaysIso(d, 1);
  return d;
}
