import type { DafStore } from "@/finance/lib/dafTypes";
import { getPnlBudgetMonths } from "@/finance/data/pnlTemplate";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { buildAgingAnalysis } from "@/finance/lib/agingAnalysis";
import { currentMonthKey, addMonthsKey } from "@/finance/lib/format";
import { daysBetweenInvoice } from "@/finance/lib/anomalyHelpers";

export type Anomaly = {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  href?: string;
};

export function buildAnomalies(store: DafStore): Anomaly[] {
  const out: Anomaly[] = [];
  const months = getPnlBudgetMonths(store.settings);
  const focus = months.filter((m) => m <= currentMonthKey()).at(-1) ?? currentMonthKey();
  const prev = addMonthsKey(focus, -1);
  const { lines } = buildPnLReportForStore(store, months);

  for (const line of lines) {
    if (line.kind !== "detail" || line.level > 1 || line.section === "produits") continue;
    const cur = line.realised[focus] ?? 0;
    const previous = line.realised[prev] ?? 0;
    if (previous > 100 && Math.abs(cur - previous) / previous >= 0.3) {
      const pct = ((cur - previous) / previous) * 100;
      out.push({
        id: `charge-mom-${line.id}`,
        severity: Math.abs(pct) >= 50 ? "critical" : "warning",
        title: `Charge ${line.label.replace(/^\s*↳\s*/, "")}`,
        detail: `${pct >= 0 ? "+" : ""}${pct.toFixed(0)} % vs mois précédent`,
        href: "/finance/analytique/budget",
      });
    }
    const plan = line.planned[focus] ?? 0;
    if (plan > 100 && cur > 0 && (cur - plan) / plan >= 0.15) {
      const pct = ((cur - plan) / plan) * 100;
      out.push({
        id: `budget-${line.id}-${focus}`,
        severity: pct >= 30 ? "critical" : "warning",
        title: `Écart budget : ${line.label.replace(/^\s*↳\s*/, "")}`,
        detail: `+${pct.toFixed(0)} % vs budget du mois`,
        href: "/finance/analytique/budget",
      });
    }
  }

  // Clients dont l'ancienneté franchit des seuils.
  const aging = buildAgingAnalysis(store.clientInvoices);
  for (const inv of aging.buckets.find((b) => b.id === "90+")?.invoices ?? []) {
    out.push({
      id: `client-90-${inv.id}`,
      severity: "critical",
      title: `Retard critique : ${inv.client || "Client"}`,
      detail: `Facture ${inv.number || inv.id} · +90 j`,
      href: "/finance/postes/clients",
    });
  }

  // Flux bancaires inhabituels (sortie > 2× moyenne mensuelle des sorties).
  const txs = store.bankTransactions ?? [];
  const outflows = txs.filter((t) => t.amount < 0);
  if (outflows.length >= 5) {
    const avg = Math.abs(outflows.reduce((s, t) => s + t.amount, 0) / outflows.length);
    const recent = outflows
      .filter((t) => (t.date || "") >= `${currentMonthKey()}-01`)
      .sort((a, b) => a.amount - b.amount);
    const worst = recent[0];
    if (worst && Math.abs(worst.amount) > avg * 2 && avg > 0) {
      out.push({
        id: `flux-${worst.id}`,
        severity: "warning",
        title: "Sortie inhabituelle",
        detail: `${worst.label || "Mouvement"} · ${Math.abs(worst.amount).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })} (> 2× moyenne)`,
        href: "/finance/situation",
      });
    }
  }

  // Croissance de retard client (jours depuis échéance > 60 et montant ouvert).
  for (const inv of store.clientInvoices) {
    if ((inv.status || "").toLowerCase() === "paye") continue;
    const due = inv.dueDate || inv.date;
    if (!due) continue;
    const days = daysBetweenInvoice(due);
    if (days >= 60 && days < 90) {
      out.push({
        id: `retard-60-${inv.id}`,
        severity: "warning",
        title: `Retard croissant : ${inv.client || "Client"}`,
        detail: `${days} j depuis échéance`,
        href: "/finance/postes/clients",
      });
    }
  }

  // Dédupliquer et limiter.
  const seen = new Set<string>();
  return out
    .filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    })
    .slice(0, 20);
}

export function anomalyBadgeCount(store: DafStore): number {
  return buildAnomalies(store).filter((a) => a.severity !== "info").length;
}
