export function fmtEuro(n: number, digits = 2): string {
  return n.toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Date courte FR style Pennylane : « 31 oct. 2026 ». */
export function fmtDateFr(iso?: string | null): string {
  if (!iso) return "";
  const raw = iso.trim();
  if (!raw) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Valeur d'affichage : vide si absente (pas de tiret placeholder). */
export function displayValue(value?: string | number | null): string {
  if (value == null) return "";
  if (typeof value === "string" && value.trim() === "") return "";
  return String(value);
}

/** Format comptable : négatif entre parenthèses. */
export function fmtEuroAccounting(n: number, digits = 0): string {
  if (n < 0) {
    const abs = Math.abs(n).toLocaleString("fr-FR", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    return `(${abs} €)`;
  }
  return fmtEuro(n, digits);
}

export function fmtPctWhole(n: number): string {
  return `${Math.round(n * 100)} %`;
}

export function fmtPct(n: number): string {
  return `${(n * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

export function currentMonthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function addMonthsKey(monthKey: string, delta: number): string {
  const [y = 1970, m = 1] = monthKey.split("-").map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return currentMonthKey(dt);
}

export function monthKeysFrom(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonthsKey(start, i));
}

export function labelMonth(monthKey: string): string {
  const [y = 1970, m = 1] = monthKey.split("-").map(Number);
  const label = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", {
    month: "short",
    year: "2-digit",
  });
  return label.replace(".", "");
}

export function uid(): string {
  return crypto.randomUUID();
}
