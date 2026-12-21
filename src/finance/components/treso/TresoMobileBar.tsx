import { AlertTriangle, Calculator, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { euroK } from "@/finance/components/treso/Flottaison";
import { fmtJourCourt } from "@/finance/lib/treso/dates";
import { cn } from "@/lib/utils";

/**
 * Bandeau sticky téléphone sous l’en-tête (qui affiche déjà la Banque).
 * Ici : point bas + actions Stats / + / tensions.
 */
export function TresoMobileBar({
  solde,
  banque,
  pointBas,
  tensions,
  onStats,
  onNouveau,
  onTensions,
}: {
  solde: number;
  banque: number;
  pointBas: { date: string; solde: number } | null;
  tensions: number;
  onStats: () => void;
  onNouveau: () => void;
  onTensions: () => void;
}) {
  const reserve = solde - banque;
  return (
    <div className="sticky top-0 z-30 -mx-3 border-b border-border/70 bg-card/95 px-3 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-card/90">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {pointBas ? (
            <>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Point bas · {fmtJourCourt(pointBas.date)}
              </p>
              <p
                className={cn(
                  "text-xl font-bold tabular-nums tracking-tight leading-none",
                  pointBas.solde < 0 && "text-error",
                )}
              >
                {euroK(pointBas.solde)}
              </p>
            </>
          ) : (
            <>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Horizon
              </p>
              <p className="text-sm font-medium text-muted-foreground">Aucun creux prévu</p>
            </>
          )}
          {reserve > 0.5 ? (
            <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              Total (banque + réserve) {euroK(solde)}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {tensions > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1 px-2.5 text-warning"
              onClick={onTensions}
              aria-label={`Points de tension : ${tensions}`}
            >
              <AlertTriangle className="h-4 w-4" />
              <span className="font-semibold tabular-nums">{tensions}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 w-11 p-0"
            onClick={onStats}
            aria-label="Stats période"
          >
            <Calculator className="h-5 w-5" />
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-11 w-11 p-0"
            onClick={onNouveau}
            aria-label="Nouveau flux"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
