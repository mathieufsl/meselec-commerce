import { Panel } from "@/finance/components/daf/AppShell";
import { Button } from "@/components/ui/button";
import type { CashPassVerdict, UpcomingPayment } from "@/finance/lib/upcomingPayments";
import { fmtDateFr, fmtEuro } from "@/finance/lib/format";
import { cn } from "@/lib/utils";

function PaymentRow({ p, signed }: { p: UpcomingPayment; signed: "in" | "out" }) {
  return (
    <li className="flex items-start justify-between gap-3 border-b border-border/40 py-1.5 last:border-0">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium">{p.label}</p>
        <p className="text-[10px] text-muted-foreground">
          {fmtDateFr(p.dueDate)}
          {p.note ? ` · ${p.note}` : p.source === "pattern" ? " · pattern" : null}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 text-xs font-semibold tabular-nums",
          signed === "out" ? "text-error" : "text-success",
        )}
      >
        {signed === "out" ? "−" : "+"}
        {fmtEuro(p.amount)}
      </span>
    </li>
  );
}

export function CashPassPanel({
  verdict,
  className,
}: {
  verdict: CashPassVerdict;
  className?: string;
}) {
  const maxAbs = Math.max(
    verdict.opening,
    Math.abs(verdict.lowestPoint),
    Math.abs(verdict.projectedClosing),
    1,
  );
  const barPct = Math.max(0, Math.min(100, (verdict.projectedClosing / maxAbs) * 100));

  return (
    <Panel
      title="Trésorerie à 30 jours · Ça passe ?"
      className={className}
      bodyClassName="space-y-3 p-3"
      actions={
        <span
          className={cn(
            "rounded-md px-2 py-0.5 text-[11px] font-semibold",
            verdict.passes ? "bg-success/15 text-success" : "bg-error/15 text-error",
          )}
        >
          {verdict.passes ? "Ça passe" : "Tension"}
        </span>
      }
    >
      <div className="grid gap-2 sm:grid-cols-4">
        <div>
          <p className="text-[10px] uppercase text-muted-foreground">Solde actuel</p>
          <p className="text-sm font-bold tabular-nums">{fmtEuro(verdict.opening)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-muted-foreground">Prélèvements</p>
          <p className="text-sm font-bold tabular-nums text-error">
            −{fmtEuro(verdict.totalOutflows)}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-muted-foreground">Encaissements</p>
          <p className="text-sm font-bold tabular-nums text-success">
            +{fmtEuro(verdict.totalInflows)}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-muted-foreground">Solde prévisionnel</p>
          <p
            className={cn(
              "text-sm font-bold tabular-nums",
              verdict.projectedClosing < 0 ? "text-error" : "text-foreground",
            )}
          >
            {fmtEuro(verdict.projectedClosing)}
          </p>
        </div>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            verdict.passes ? "bg-success" : "bg-error",
          )}
          style={{ width: `${barPct}%` }}
        />
      </div>

      {!verdict.passes && verdict.tensionDate ? (
        <p className="rounded-md bg-error/10 px-2.5 py-1.5 text-xs text-error">
          Tension trésorerie le {fmtDateFr(verdict.tensionDate)} (point bas{" "}
          {fmtEuro(verdict.lowestPoint)}).
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Sorties ({verdict.payments.length})
          </p>
          <ul className="max-h-40 overflow-y-auto">
            {verdict.payments.slice(0, 8).map((p) => (
              <PaymentRow key={p.id} p={p} signed="out" />
            ))}
            {verdict.payments.length === 0 ? (
              <li className="text-xs text-muted-foreground">Aucune sortie sur 30 j.</li>
            ) : null}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Encaissements ({verdict.inflows.length})
          </p>
          <ul className="max-h-40 overflow-y-auto">
            {verdict.inflows.slice(0, 8).map((p) => (
              <PaymentRow key={p.id} p={p} signed="in" />
            ))}
            {verdict.inflows.length === 0 ? (
              <li className="text-xs text-muted-foreground">Aucun encaissement attendu.</li>
            ) : null}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

export function DetectedPatternsPanel({
  patterns,
  onConfirm,
  onIgnore,
}: {
  patterns: Array<{
    id: string;
    label: string;
    averageAmount: number;
    nextDate: string;
    periodicity: string;
    status: string;
  }>;
  onConfirm: (id: string) => void;
  onIgnore: (id: string) => void;
}) {
  if (!patterns.length) return null;
  return (
    <Panel title="Dépenses récurrentes détectées" bodyClassName="p-3">
      <ul className="space-y-2">
        {patterns.slice(0, 6).map((p) => (
          <li
            key={p.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/50 px-2.5 py-2"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-medium">{p.label}</p>
              <p className="text-[10px] text-muted-foreground">
                ~{fmtEuro(p.averageAmount)} vers le {fmtDateFr(p.nextDate)} ({p.periodicity})
                {p.status === "confirmed" ? " · confirmé" : ""}
              </p>
            </div>
            {p.status === "suggested" ? (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  onClick={() => onConfirm(p.id)}
                >
                  Confirmer
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-[11px]"
                  onClick={() => onIgnore(p.id)}
                >
                  Ignorer
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
