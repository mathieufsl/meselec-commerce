import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { KpiStrip, Panel } from "@/finance/components/daf/AppShell";
import { MiniSparkline } from "@/finance/components/daf/MorningBrief";
import type { BriefingData } from "@/finance/lib/briefingBuilder";
import type { ChantierRow } from "@/finance/lib/chantiersEngine";
import { fmtEuro } from "@/finance/lib/format";
import { clientsInvoiceSearch } from "@/finance/lib/invoiceStatus";
import type { HealthScore, MorningBriefItem } from "@/finance/lib/morningBrief";
import { cn } from "@/lib/utils";

export function HomeCockpit({
  cash,
  cashTone,
  selectionLabel,
  briefing,
  brief,
  healthScores,
  topCa,
  topRetard,
}: {
  cash: number;
  cashTone: "good" | "bad" | "warn" | "default";
  selectionLabel: string;
  briefing: BriefingData;
  brief: MorningBriefItem[];
  healthScores: Array<{ title: string; score: HealthScore }>;
  topCa: ChantierRow[];
  topRetard: ChantierRow[];
}) {
  const gaugePct = Math.max(0, Math.min(120, briefing.pnl.pct));

  const topActions = [
    ...briefing.alerts
      .filter((a) => a.severity === "critical" || a.severity === "warning")
      .slice(0, 6)
      .map((a) => ({
        id: a.id,
        title: a.title,
        detail: a.detail,
        href: a.href ?? "/finance/situation",
        tone: a.severity === "critical" ? ("bad" as const) : ("warn" as const),
      })),
    ...brief
      .filter((b) => b.tone === "bad" || b.tone === "warn")
      .slice(0, 2)
      .map((b) => ({
        id: `brief-${b.id}`,
        title: b.question,
        detail: b.answer,
        href: b.href ?? "/finance/situation",
        tone: b.tone === "bad" ? ("bad" as const) : ("warn" as const),
      })),
  ]
    .filter((item, i, arr) => arr.findIndex((x) => x.title === item.title) === i)
    .slice(0, 6);

  const okItems = brief.filter((b) => b.tone === "good").slice(0, 3);

  return (
    <div className="space-y-4">
      <KpiStrip
        items={[
          {
            label: "Solde banque",
            value: fmtEuro(briefing.bank.balance, 2),
            hint: briefing.bank.hint,
            tone: briefing.bank.stale ? "warn" : cashTone === "bad" ? "bad" : "good",
            sparkline: briefing.bank.sparkline,
          },
          {
            label: "Cette semaine · entrées",
            value: fmtEuro(briefing.week.entrees),
            tone: "good",
          },
          {
            label: "Cette semaine · sorties",
            value: fmtEuro(briefing.week.sorties),
            tone: "bad",
          },
          {
            label: "Net semaine",
            value: fmtEuro(briefing.week.net),
            tone: briefing.week.net < 0 ? "bad" : "good",
          },
          {
            label: "Runway",
            value: briefing.runway.label,
            hint: briefing.runway.hint,
            tone: briefing.runway.tone,
          },
          {
            label: "BFR",
            value: fmtEuro(briefing.bfr.bfr),
            tone: briefing.bfr.aboveThreshold ? "warn" : "default",
            hint:
              briefing.bfr.deltaM1 != null
                ? `Δ M-1 ${briefing.bfr.deltaM1 >= 0 ? "+" : ""}${fmtEuro(briefing.bfr.deltaM1)}`
                : undefined,
          },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-2xl border border-border/70 bg-card px-5 py-5 shadow-sm sm:px-6">
          <p className="text-xs font-medium text-muted-foreground">Trésorerie · {selectionLabel}</p>
          <p
            className={cn(
              "mt-1 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl",
              cashTone === "bad" && "text-error",
              cashTone === "warn" && "text-warning",
              cashTone === "good" && "text-success",
            )}
          >
            {fmtEuro(cash)}
          </p>

          {healthScores.length > 0 ? (
            <div
              className={cn(
                "mt-4 grid gap-2",
                healthScores.length <= 2
                  ? "grid-cols-2"
                  : healthScores.length === 3
                    ? "grid-cols-3"
                    : "grid-cols-2 sm:grid-cols-4",
              )}
            >
              {healthScores.map((h) => (
                <div
                  key={h.title}
                  className={cn(
                    "rounded-lg border px-2.5 py-2",
                    h.score.level === "good" && "border-success/25 bg-success-subtle/40",
                    h.score.level === "warn" && "border-warning/30 bg-warning-subtle/40",
                    h.score.level === "bad" && "border-error/25 bg-error-subtle/40",
                  )}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {h.title}
                  </p>
                  <p className="text-sm font-semibold">
                    {h.score.label}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      ({h.score.score})
                    </span>
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <Panel title="Résultat YTD vs budget" bodyClassName="p-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-lg font-bold tabular-nums">{fmtEuro(briefing.pnl.resultatYtd)}</p>
              <p className="text-xs text-muted-foreground">
                Budget {fmtEuro(briefing.pnl.budgetYtd)} · {briefing.pnl.pct.toFixed(0)} %
              </p>
            </div>
            <MiniSparkline values={briefing.bank.sparkline} />
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full",
                gaugePct >= 100 ? "bg-success" : gaugePct >= 80 ? "bg-warning" : "bg-primary",
              )}
              style={{ width: `${Math.min(100, gaugePct)}%` }}
            />
          </div>
        </Panel>
      </div>

      {topActions.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Alertes ({topActions.length})</h2>
            <Link
              to="/finance/situation"
              className="text-[11px] text-muted-foreground hover:underline"
            >
              Situation
            </Link>
          </div>
          <ul className="space-y-2">
            {topActions.map((item) => (
              <li key={item.id}>
                <Link
                  to={item.href ?? "/finance/situation"}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors hover:bg-muted/40",
                    item.tone === "bad" && "border-error/25 bg-error-subtle/30",
                    item.tone === "warn" && "border-warning/30 bg-warning-subtle/30",
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{item.detail}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(topCa.length > 0 || topRetard.length > 0) && (
        <section className="grid gap-3 sm:grid-cols-2">
          {topCa.length > 0 ? (
            <div className="rounded-xl border border-border/60 bg-card px-3 py-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Top CA</h2>
                <Link
                  to="/finance/chantiers"
                  className="text-[11px] text-muted-foreground hover:underline"
                >
                  Chantiers
                </Link>
              </div>
              <ul className="space-y-1.5">
                {topCa.slice(0, 5).map((r) => (
                  <li key={r.key}>
                    <Link
                      to="/finance/postes/clients"
                      search={clientsInvoiceSearch({
                        client: r.code ? undefined : r.label,
                        chantier: r.code || undefined,
                      })}
                      className="flex items-center justify-between gap-2 rounded-md px-1 py-0.5 text-xs hover:bg-muted/50"
                    >
                      <span className="min-w-0 truncate font-medium text-primary">{r.label}</span>
                      <span className="flex shrink-0 items-center gap-1 tabular-nums text-muted-foreground">
                        {fmtEuro(r.caFactureTtc)}
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {topRetard.length > 0 ? (
            <div className="rounded-xl border border-error/20 bg-error-subtle/20 px-3 py-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Retards</h2>
                <Link
                  to="/finance/postes/clients"
                  search={{ status: "late" }}
                  className="text-[11px] text-muted-foreground hover:underline"
                >
                  Factures
                </Link>
              </div>
              <ul className="space-y-1.5">
                {topRetard.slice(0, 5).map((r) => (
                  <li key={r.key}>
                    <Link
                      to="/finance/postes/clients"
                      search={clientsInvoiceSearch({
                        client: r.code ? undefined : r.label,
                        chantier: r.code || undefined,
                        status: "late",
                      })}
                      className="flex items-center justify-between gap-2 rounded-md px-1 py-0.5 text-xs hover:bg-error-subtle/40"
                    >
                      <span className="min-w-0 truncate font-medium text-primary">{r.label}</span>
                      <span className="flex shrink-0 items-center gap-1 tabular-nums text-error">
                        {fmtEuro(r.enRetardTtc)}
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      )}

      {okItems.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Indicateurs</h2>
          <ul className="grid gap-2 sm:grid-cols-3">
            {okItems.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-border/60 bg-card px-3 py-2.5 text-sm"
              >
                <p className="text-[11px] text-muted-foreground">{item.question}</p>
                <p className="mt-0.5 font-medium">{item.answer}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2 pt-1">
        <QuickLink to="/finance/situation" label="Situation" />
        <QuickLink to="/finance/forecast" label="Prévisions" />
        <QuickLink to="/finance/chantiers" label="Chantiers" />
        <QuickLink to="/finance/postes/clients" label="Factures clients" />
      </div>
    </div>
  );
}

function QuickLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
    >
      {label}
      <ArrowRight className="h-3 w-3" />
    </Link>
  );
}
