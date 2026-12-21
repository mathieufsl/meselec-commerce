import { addMonths, format as formatDate } from "date-fns";
import type { BankTransaction, DafStore } from "@/finance/lib/dafTypes";

export type DetectedPattern = {
  id: string;
  label: string;
  normalizedLabel: string;
  periodicity: "mensuel" | "trimestriel" | "annuel";
  averageAmount: number;
  nextDate: string;
  occurrences: number;
  status: "suggested" | "confirmed" | "ignored";
};

function normalizeLabel(raw?: string): string {
  return (raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\d{1,4}[/.-]\d{1,2}([/.-]\d{2,4})?/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectPeriodicity(dates: string[]): "mensuel" | "trimestriel" | "annuel" | null {
  if (dates.length < 3) return null;
  const sorted = [...dates].sort();
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = new Date(`${sorted[i - 1]}T12:00:00`).getTime();
    const b = new Date(`${sorted[i]}T12:00:00`).getTime();
    gaps.push(Math.round((b - a) / (1000 * 60 * 60 * 24)));
  }
  const avg = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  if (avg >= 25 && avg <= 40) return "mensuel";
  if (avg >= 80 && avg <= 110) return "trimestriel";
  if (avg >= 300 && avg <= 400) return "annuel";
  return null;
}

function nextFromPeriodicity(
  lastDate: string,
  periodicity: DetectedPattern["periodicity"],
): string {
  const d = new Date(`${lastDate}T12:00:00`);
  if (periodicity === "mensuel") return formatDate(addMonths(d, 1), "yyyy-MM-dd");
  if (periodicity === "trimestriel") return formatDate(addMonths(d, 3), "yyyy-MM-dd");
  return formatDate(addMonths(d, 12), "yyyy-MM-dd");
}

export function detectSpendPatterns(
  transactions: BankTransaction[],
  confirmedIds: string[] = [],
  ignoredIds: string[] = [],
): DetectedPattern[] {
  const outflows = transactions.filter((t) => t.amount < 0 && t.date);
  const groups = new Map<string, BankTransaction[]>();
  for (const tx of outflows) {
    const key = normalizeLabel(tx.label);
    if (key.length < 4) continue;
    const list = groups.get(key) ?? [];
    list.push(tx);
    groups.set(key, list);
  }

  const patterns: DetectedPattern[] = [];
  for (const [normalizedLabel, list] of groups) {
    if (list.length < 3) continue;
    const dates = list.map((t) => t.date.slice(0, 10)).sort();
    const periodicity = detectPeriodicity(dates);
    if (!periodicity) continue;
    const amounts = list.map((t) => Math.abs(t.amount));
    const averageAmount = Math.round(amounts.reduce((s, a) => s + a, 0) / amounts.length);
    if (averageAmount < 200) continue;
    const last = dates[dates.length - 1]!;
    const id = `pat-${normalizedLabel.slice(0, 40).replace(/\s+/g, "-")}`;
    const status = ignoredIds.includes(id)
      ? "ignored"
      : confirmedIds.includes(id)
        ? "confirmed"
        : "suggested";
    patterns.push({
      id,
      label: list[0]?.label || normalizedLabel,
      normalizedLabel,
      periodicity,
      averageAmount,
      nextDate: nextFromPeriodicity(last, periodicity),
      occurrences: list.length,
      status,
    });
  }

  return patterns
    .filter((p) => p.status !== "ignored")
    .sort((a, b) => b.averageAmount - a.averageAmount)
    .slice(0, 12);
}

export function applyPatternStatuses(
  patterns: DetectedPattern[],
  store: DafStore,
): DetectedPattern[] {
  const confirmed = store.confirmedPatternIds ?? [];
  const ignored = store.ignoredPatternIds ?? [];
  return patterns
    .map((p): DetectedPattern => ({
      ...p,
      status: ignored.includes(p.id)
        ? "ignored"
        : confirmed.includes(p.id)
          ? "confirmed"
          : "suggested",
    }))
    .filter((p) => p.status !== "ignored");
}
