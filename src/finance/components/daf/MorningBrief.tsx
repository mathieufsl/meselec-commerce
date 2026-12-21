import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DafAlert, HealthScore, MorningBriefItem } from "@/finance/lib/morningBrief";

export function MorningBriefPanel({ items }: { items: MorningBriefItem[] }) {
  return (
    <section className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Brief du lundi matin</h2>
          <p className="text-xs text-muted-foreground">5 réponses en un coup d’œil</p>
        </div>
      </div>
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              "rounded-lg border px-3 py-2.5",
              item.tone === "good" && "border-success/25 bg-success-subtle/40",
              item.tone === "bad" && "border-error/25 bg-error-subtle/40",
              item.tone === "warn" && "border-warning/30 bg-warning-subtle/50",
              item.tone === "neutral" && "border-border/60 bg-muted/20",
            )}
          >
            <p className="text-[11px] font-medium text-muted-foreground">{item.question}</p>
            <div className="mt-0.5 flex items-start justify-between gap-2">
              <p className="text-sm font-semibold leading-snug text-foreground">{item.answer}</p>
              {item.href ? (
                <Link
                  to={item.href}
                  className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-primary hover:underline"
                >
                  Voir <ArrowRight className="h-3 w-3" />
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HealthScoreCard({ title, score }: { title: string; score: HealthScore }) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-3 shadow-sm",
        score.level === "good" && "border-success/30 bg-success-subtle/50",
        score.level === "warn" && "border-warning/30 bg-warning-subtle/50",
        score.level === "bad" && "border-error/30 bg-error-subtle/50",
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{score.score}</p>
      <p
        className={cn(
          "text-xs font-medium",
          score.level === "good" && "text-success",
          score.level === "warn" && "text-warning",
          score.level === "bad" && "text-error",
        )}
      >
        {score.label}
      </p>
    </div>
  );
}

export function AlertsPanel({ alerts }: { alerts: DafAlert[] }) {
  return (
    <section className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold tracking-tight">Alertes</h2>
      <ul className="space-y-2">
        {alerts.map((alert) => (
          <li
            key={alert.id}
            className={cn(
              "flex gap-2 rounded-lg border px-3 py-2",
              alert.severity === "critical" && "border-error/30 bg-error-subtle/40",
              alert.severity === "warning" && "border-warning/30 bg-warning-subtle/40",
              alert.severity === "info" && "border-border/60 bg-muted/20",
            )}
          >
            {alert.severity === "critical" ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-error" />
            ) : alert.severity === "warning" ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{alert.title}</p>
              <p className="text-xs text-muted-foreground">{alert.detail}</p>
              {alert.href ? (
                <Link
                  to={alert.href}
                  className="mt-1 inline-flex text-[11px] text-primary hover:underline"
                >
                  Ouvrir <ArrowRight className="ml-0.5 h-3 w-3" />
                </Link>
              ) : null}
            </div>
            {alert.severity === "info" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MiniSparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 64;
  const h = 18;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 2) - 1;
      return `${x},${y}`;
    })
    .join(" ");
  const up = values[values.length - 1]! >= values[0]!;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn("h-[18px] w-16", className)} aria-hidden>
      <polyline
        fill="none"
        stroke={up ? "var(--color-success, #04A957)" : "var(--color-error, #E5484D)"}
        strokeWidth="1.5"
        points={points}
      />
    </svg>
  );
}
