import { fmtJourCourt } from "@/finance/lib/treso/dates";
import type { DetailReserve } from "@/finance/lib/treso/engine";
import { euroK } from "@/finance/components/treso/Flottaison";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

function fmtEuro(n: number): string {
  return n.toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  });
}

/** Solde du jour et point bas à venir. */
export function PilotageDuJour({
  solde,
  pointBas,
  banque,
  reserve,
  detailReserve,
  compact = false,
}: {
  solde: number;
  pointBas: { date: string; solde: number } | null;
  /** Solde bancaire Pennylane (hors réserve). */
  banque?: number;
  /** Part du solde mise à l'abri sur le compte de réserve. */
  reserve?: { nom: string; montant: number } | null;
  /** Détail du calcul réserve (point saisi + virements). */
  detailReserve?: DetailReserve | null;
  /** En-tête app : libellés courts, réserve en title seulement. */
  compact?: boolean;
}) {
  const reserveTitle = reserve
    ? `Solde bancaire + réserve chez ${reserve.nom} : ${euroK(reserve.montant)}`
    : undefined;
  const banqueMontant = banque ?? (reserve ? solde - reserve.montant : solde);

  const soldeNode = (
    <p className="flex min-w-0 items-baseline gap-1" title={reserveTitle}>
      <span className="text-xs text-muted-foreground">Solde</span>
      <span
        className={cn(
          "font-bold tabular-nums tracking-tight",
          compact ? "text-sm" : "text-lg",
          solde < 0 && "text-error",
          (reserve || detailReserve) && "underline decoration-dotted underline-offset-2",
        )}
      >
        {euroK(solde)}
      </span>
      {reserve && !compact ? (
        <span className="text-xs text-muted-foreground" title={reserveTitle}>
          dont {euroK(reserve.montant)} en réserve
        </span>
      ) : null}
    </p>
  );

  return (
    <div
      className={cn(
        "flex items-baseline",
        compact
          ? "shrink-0 gap-2.5 whitespace-nowrap"
          : "min-w-0 shrink-0 flex-wrap gap-x-4 gap-y-0.5 sm:flex-nowrap sm:whitespace-nowrap",
      )}
    >
      {reserve || detailReserve ? (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="shrink-0 text-left hover:opacity-90">
              {soldeNode}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(28rem,calc(100vw-1.5rem))] space-y-3 p-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Composition du solde
              </p>
              <dl className="mt-1.5 space-y-1 text-xs tabular-nums">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Banque Pennylane</dt>
                  <dd className="font-medium">{fmtEuro(banqueMontant)}</dd>
                </div>
                {reserve ? (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Réserve ({reserve.nom})</dt>
                    <dd className="font-medium">{fmtEuro(reserve.montant)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3 border-t border-border/60 pt-1 font-semibold">
                  <dt>Total affiché</dt>
                  <dd>{fmtEuro(solde)}</dd>
                </div>
              </dl>
            </div>

            {detailReserve ? (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Calcul réserve
                </p>
                <dl className="mt-1.5 space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      Solde saisi · {fmtJourCourt(detailReserve.soldeDate)}
                    </dt>
                    <dd className="font-medium">{fmtEuro(detailReserve.soldeSaisi)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Mises à l&apos;abri</dt>
                    <dd className="font-medium text-success">
                      +{fmtEuro(detailReserve.partis)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Réinjections</dt>
                    <dd className="font-medium text-error">
                      −{fmtEuro(detailReserve.revenus)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-border/60 pt-1 font-semibold">
                    <dt>Réserve aujourd&apos;hui</dt>
                    <dd>{fmtEuro(detailReserve.solde)}</dd>
                  </div>
                </dl>
                {detailReserve.mouvements.length ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto border-t border-border/50 pt-2">
                    {detailReserve.mouvements.map((m, i) => (
                      <li key={`${m.date}-${i}`} className="text-[11px] leading-snug">
                        <div className="flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="text-muted-foreground">{fmtJourCourt(m.date)}</span>
                          <span
                            className={cn(
                              "font-medium",
                              m.delta >= 0 ? "text-success" : "text-error",
                            )}
                          >
                            {m.delta >= 0 ? "+" : "−"}
                            {fmtEuro(Math.abs(m.delta))}
                          </span>
                        </div>
                        <p className="truncate text-muted-foreground" title={m.label}>
                          {m.label}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Aucun virement {detailReserve.nom} après le solde saisi.
                  </p>
                )}
              </div>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : (
        soldeNode
      )}
      {pointBas ? (
        <p
          className="flex shrink-0 items-baseline gap-1"
          title={`Point bas le ${fmtJourCourt(pointBas.date)}`}
        >
          <span className="text-xs text-muted-foreground">
            {compact ? "Bas" : "Point bas"}
          </span>
          <span
            className={cn(
              "font-bold tabular-nums tracking-tight",
              compact ? "text-sm" : "text-lg",
              pointBas.solde < 0 && "text-error",
            )}
          >
            {euroK(pointBas.solde)}
          </span>
          <span className="text-xs text-muted-foreground">
            · {fmtJourCourt(pointBas.date)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
