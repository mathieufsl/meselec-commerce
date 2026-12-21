import type { ClientInvoice, DafStore } from "@/finance/lib/dafTypes";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { currentMonthKey, fmtEuro, labelMonth } from "@/finance/lib/format";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { monthTotalThrough, ytdThroughMonth } from "@/finance/lib/pnlEngine";
import { buildProjectPilotageRows } from "@/finance/lib/projectedCa";
import { buildTresoForecast, summarizeTresoForecast } from "@/finance/lib/tresoForecast";

export type MorningBriefItem = {
  id: string;
  question: string;
  answer: string;
  tone: "good" | "bad" | "warn" | "neutral";
  href?: string | undefined;
};

export type HealthScore = {
  score: number;
  level: "good" | "warn" | "bad";
  label: string;
  parts: Array<{ label: string; value: number; weight: number }>;
};

export type DafAlert = {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  href?: string | undefined;
};

function daysBetween(isoDate: string, now = new Date()): number {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
}

function focusBudgetMonth(store?: DafStore): string {
  const months = getPnlBudgetMonths(store?.settings);
  return months.filter((m) => m <= currentMonthKey()).at(-1) ?? months[0]!;
}

function overdueInvoices(store: DafStore, minDays = 0): ClientInvoice[] {
  const today = new Date();
  return store.clientInvoices
    .filter((inv) => {
      if (inv.status === "paye") return false;
      if (inv.status === "en_retard") {
        if (!inv.dueDate) return minDays <= 0;
        return daysBetween(inv.dueDate, today) >= minDays;
      }
      if (!inv.dueDate) return false;
      return daysBetween(inv.dueDate, today) >= Math.max(minDays, 1);
    })
    .sort((a, b) => (b.amountTtc ?? 0) - (a.amountTtc ?? 0));
}

export function buildMorningBrief(store: DafStore): MorningBriefItem[] {
  const threshold = store.settings.alertTresoThreshold;
  const forecast = buildTresoForecast(store, 4);
  const { lowMonths, fundingNeed, lowest } = summarizeTresoForecast(forecast, threshold);
  const overdue = overdueInvoices(store, 0).slice(0, 3);
  const months = getPnlBudgetMonths(store.settings);
  const focus = focusBudgetMonth(store);
  const ytdMonths = ytdThroughMonth(months, focus);
  const { lines } = buildPnLReportForStore(store, months);
  const resultLine = lines.find((l) => l.id === "resultat_avant_is");
  const resultYtd = resultLine ? monthTotalThrough(resultLine.realised, ytdMonths) : 0;
  const budgetYtd = resultLine ? monthTotalThrough(resultLine.planned, ytdMonths) : 0;
  const resultOk = resultYtd >= budgetYtd;
  const projects = buildProjectPilotageRows(store.projectedCaSnapshot);
  const caProjete = projects.reduce((sum, row) => sum + row.caProjeteMoisHt, 0);
  const resteAFacturer = projects.reduce((sum, row) => sum + (row.resteAFacturerHt ?? 0), 0);

  let worstGap: { label: string; pct: number } | null = null;
  for (const line of lines) {
    if (line.kind !== "detail" || line.level > 1) continue;
    if (line.section !== "charges") continue;
    const real = line.realised[focus] ?? 0;
    const plan = line.planned[focus] ?? 0;
    if (plan <= 0 || real <= 0) continue;
    const pct = ((real - plan) / plan) * 100;
    if (pct >= 15 && (!worstGap || pct > worstGap.pct)) {
      worstGap = { label: line.label, pct };
    }
  }

  return [
    {
      id: "cash",
      question: "Trésorerie",
      answer: fmtEuro(store.bankBalance),
      tone: store.bankBalance < threshold ? "bad" : "good",
      href: "/finance/situation",
    },
    {
      id: "result",
      question: "Résultat vs budget",
      answer:
        budgetYtd === 0
          ? fmtEuro(resultYtd)
          : resultOk
            ? `${fmtEuro(resultYtd)} (budget ${fmtEuro(budgetYtd)})`
            : `${fmtEuro(resultYtd)} / budget ${fmtEuro(budgetYtd)}`,
      tone: budgetYtd === 0 ? "neutral" : resultOk ? "good" : "bad",
      href: "/finance/situation",
    },
    {
      id: "overdue",
      question: "Factures en retard",
      answer: overdue.length
        ? overdue.map((i) => `${i.client} (${fmtEuro(i.amountTtc ?? 0)})`).join(" · ")
        : "Aucune",
      tone: overdue.length ? "warn" : "good",
      href: "/finance/postes/clients",
    },
    {
      id: "treso-low",
      question: "Trésorerie à 3 mois",
      answer: fundingNeed
        ? `Besoin ${fmtEuro(fundingNeed)} avant ${labelMonth(lowest.monthKey)}`
        : lowMonths.length
          ? lowMonths.map((r) => labelMonth(r.monthKey)).join(", ")
          : "Au-dessus du seuil",
      tone: fundingNeed || lowMonths.length ? "bad" : "good",
      href: "/finance/forecast",
    },
    {
      id: "production",
      question: "Production du mois",
      answer: projects.length
        ? `Projeté ${fmtEuro(caProjete)} · reste ${fmtEuro(resteAFacturer)}`
        : "Snapshot non synchronisé",
      tone: projects.length ? (resteAFacturer > 0 ? "warn" : "good") : "neutral",
      href: "/finance/chantiers",
    },
    {
      id: "charge-drift",
      question: "Écart charges",
      answer: worstGap ? `${worstGap.label} (+${worstGap.pct.toFixed(0)} %)` : "Aucun > 15 %",
      tone: worstGap ? "warn" : "good",
      href: "/finance/analytique/budget",
    },
  ];
}

export function buildHealthScore(store: DafStore): HealthScore {
  const threshold = Math.max(store.settings.alertTresoThreshold, 1);
  const forecast = buildTresoForecast(store, 3);
  const coverMonths = store.bankBalance / threshold;
  const coverScore = Math.max(0, Math.min(100, (coverMonths / 2) * 100));

  const overdue = overdueInvoices(store, 60);
  const overdueAmt = overdue.reduce((s, i) => s + (i.amountTtc ?? 0), 0);
  const openAmt = store.clientInvoices
    .filter((i) => i.status !== "paye")
    .reduce((s, i) => s + (i.amountTtc ?? 0), 0);
  const unpaidRate = openAmt > 0 ? overdueAmt / openAmt : 0;
  const unpaidScore = Math.max(0, 100 - unpaidRate * 200);

  const months = getPnlBudgetMonths(store.settings);
  const focus = focusBudgetMonth(store);
  const ytdMonths = ytdThroughMonth(months, focus);
  const { lines } = buildPnLReportForStore(store, months);
  const resultLine = lines.find((l) => l.id === "resultat_avant_is");
  const real = resultLine ? monthTotalThrough(resultLine.realised, ytdMonths) : 0;
  const plan = resultLine ? monthTotalThrough(resultLine.planned, ytdMonths) : 0;
  const budgetScore =
    plan === 0 ? 50 : Math.max(0, Math.min(100, 50 + ((real - plan) / Math.abs(plan)) * 50));

  const lowAhead = forecast.some((r) => r.closing < threshold);
  const tresoScore = lowAhead ? Math.min(coverScore, 40) : coverScore;

  const parts = [
    { label: "Couverture tréso", value: tresoScore, weight: 0.35 },
    { label: "Impayés > 60 j", value: unpaidScore, weight: 0.25 },
    { label: "Écart budget résultat", value: budgetScore, weight: 0.4 },
  ];
  const score = Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0));
  const level = score >= 70 ? "good" : score >= 45 ? "warn" : "bad";
  const label = level === "good" ? "OK" : level === "warn" ? "Vigilance" : "Critique";

  return { score, level, label, parts };
}

export function buildDafAlerts(store: DafStore): DafAlert[] {
  const alerts: DafAlert[] = [];
  const threshold = store.settings.alertTresoThreshold;
  const forecast = buildTresoForecast(store, 4);
  const { fundingNeed, lowest, lowMonths } = summarizeTresoForecast(forecast, threshold);

  if (fundingNeed > 0) {
    alerts.push({
      id: "funding-need",
      severity: "critical",
      title: `Besoin de financement ${fmtEuro(fundingNeed)}`,
      detail: `Point bas ${labelMonth(lowest.monthKey)} · ${lowMonths.length} mois sous seuil`,
      href: "/finance/forecast",
    });
  } else {
    const m2 = forecast[2];
    if (m2 && m2.closing < threshold) {
      alerts.push({
        id: "treso-m2",
        severity: "critical",
        title: `Trésorerie sous seuil en ${labelMonth(m2.monthKey)}`,
        detail: `Prévision ${fmtEuro(m2.closing)} vs seuil ${fmtEuro(threshold)}`,
        href: "/finance/forecast",
      });
    }
  }

  const overdue60 = overdueInvoices(store, 60);
  if (overdue60.length) {
    const total = overdue60.reduce((s, i) => s + (i.amountTtc ?? 0), 0);
    alerts.push({
      id: "overdue-60",
      severity: "critical",
      title: `${overdue60.length} facture(s) impayée(s) > 60 jours`,
      detail: `Total ${fmtEuro(total)}`,
      href: "/finance/postes/clients",
    });
  }

  const projects = buildProjectPilotageRows(store.projectedCaSnapshot);
  const resteAFacturer = projects.reduce((sum, row) => sum + (row.resteAFacturerHt ?? 0), 0);
  if (resteAFacturer > 50_000) {
    alerts.push({
      id: "reste-facturer",
      severity: "warning",
      title: "Reste à facturer élevé",
      detail: `${fmtEuro(resteAFacturer)} sur ${projects.length} affaire(s)`,
      href: "/finance/chantiers",
    });
  }

  const focus = focusBudgetMonth(store);
  const { lines } = buildPnLReportForStore(store);
  for (const line of lines) {
    if (line.kind !== "detail" || line.level > 1 || line.section !== "charges") continue;
    const real = line.realised[focus] ?? 0;
    const plan = line.planned[focus] ?? 0;
    if (plan <= 0) continue;
    const pct = ((real - plan) / plan) * 100;
    if (pct >= 20) {
      alerts.push({
        id: `budget-${line.id}`,
        severity: "warning",
        title: `Dépassement budget : ${line.label}`,
        detail: `+${pct.toFixed(0)} % vs budget ce mois`,
        href: "/finance/analytique/budget",
      });
      break;
    }
  }

  if (store.bankBalance < threshold) {
    alerts.push({
      id: "cash-now",
      severity: "warning",
      title: "Solde bancaire sous le seuil d’alerte",
      detail: `${fmtEuro(store.bankBalance)} < ${fmtEuro(threshold)}`,
      href: "/finance/situation",
    });
  }

  if (!alerts.length) {
    alerts.push({
      id: "ok",
      severity: "info",
      title: "Aucune alerte",
      detail: "",
    });
  }

  return alerts;
}

/** Mini série pour sparklines (soldes forecast closings). */
export function kpiSparkSeries(store: DafStore): number[] {
  return buildTresoForecast(store, 6).map((r) => r.closing);
}
