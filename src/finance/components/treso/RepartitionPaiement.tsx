import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { euroK } from "@/finance/components/treso/Flottaison";
import { addMonthsIso, monthEndIso } from "@/finance/lib/treso/dates";
import { repartitionParDefaut } from "@/finance/lib/treso/repartitions";
import type { PartRepartition } from "@/finance/lib/treso/types";
import { cn } from "@/lib/utils";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Payer (ou encaisser) un flux en plusieurs fois : une ligne par part, montant et date.
 * Par défaut : moitié fin du mois, moitié fin du mois suivant.
 */
export function RepartitionPaiement({
  total,
  parts: partsEnregistrees,
  today,
  sens,
  onSave,
}: {
  /** Montant TTC du flux complet. */
  total: number;
  parts: PartRepartition[] | null;
  today: string;
  sens: "entree" | "sortie";
  onSave: (parts: PartRepartition[] | null) => void;
}) {
  const [ouvert, setOuvert] = useState(Boolean(partsEnregistrees));
  const [parts, setParts] = useState<PartRepartition[]>(
    () => partsEnregistrees ?? repartitionParDefaut(total, today),
  );
  useEffect(() => {
    setOuvert(Boolean(partsEnregistrees));
    setParts(partsEnregistrees ?? repartitionParDefaut(total, today));
  }, [partsEnregistrees, total, today]);

  const somme = round2(parts.reduce((s, p) => s + p.montant, 0));
  const ecart = round2(total - somme);
  const valide = parts.length >= 2 && Math.abs(ecart) < 1 && parts.every((p) => p.date);
  const set = (i: number, patch: Partial<PartRepartition>) =>
    setParts((l) => l.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const verbe = sens === "sortie" ? "Payer" : "Encaisser";

  if (!ouvert) {
    return (
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="text-xs font-medium text-primary hover:underline"
      >
        {verbe} en plusieurs fois
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border/70 p-3">
      <p className="text-xs font-semibold">
        {verbe} en {parts.length} fois
        <span className="font-normal text-muted-foreground"> · total {euroK(total)}</span>
      </p>
      <ul className="space-y-1.5">
        {parts.map((p, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <Input
              aria-label={`Montant de la part ${i + 1}`}
              type="number"
              inputMode="decimal"
              value={p.montant || ""}
              onChange={(e) => set(i, { montant: Math.max(0, Number(e.target.value) || 0) })}
              className="h-8 w-28 text-right text-sm tabular-nums"
            />
            <span className="text-xs text-muted-foreground">€ le</span>
            <Input
              aria-label={`Date de la part ${i + 1}`}
              type="date"
              value={p.date}
              onChange={(e) => e.target.value && set(i, { date: e.target.value })}
              className="h-8 min-w-0 flex-1 text-sm"
            />
            <button
              type="button"
              title="Fin de ce mois-là"
              onClick={() => set(i, { date: monthEndIso(p.date || today) })}
              className="h-8 shrink-0 rounded-md border border-input px-1.5 text-[11px] font-medium hover:bg-muted"
            >
              FDM
            </button>
            {parts.length > 2 ? (
              <button
                type="button"
                aria-label={`Retirer la part ${i + 1}`}
                onClick={() => setParts((l) => l.filter((_, k) => k !== i))}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() =>
            setParts((l) => {
              const derniere = l[l.length - 1]?.date || today;
              return [
                ...l,
                { date: monthEndIso(addMonthsIso(derniere, 1, 1)), montant: Math.max(0, ecart) },
              ];
            })
          }
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <Plus className="h-3 w-3" />
          Une échéance
        </button>
        <button
          type="button"
          onClick={() => {
            const n = parts.length;
            const part = round2(total / n);
            setParts((l) =>
              l.map((p, k) => ({
                ...p,
                montant: k === n - 1 ? round2(total - part * (n - 1)) : part,
              })),
            );
          }}
          className="font-medium text-primary hover:underline"
        >
          Parts égales
        </button>
        {Math.abs(ecart) >= 1 ? (
          <span className={cn("ml-auto tabular-nums", "text-error")}>
            {ecart > 0 ? `Reste ${euroK(ecart)} à répartir` : `${euroK(-ecart)} en trop`}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          disabled={!valide}
          onClick={() => onSave(parts.map((p) => ({ date: p.date, montant: round2(p.montant) })))}
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          Enregistrer
        </button>
        <button
          type="button"
          onClick={() => {
            if (partsEnregistrees) onSave(null);
            else setOuvert(false);
          }}
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {partsEnregistrees ? "Payer en une fois" : "Annuler"}
        </button>
      </div>
    </div>
  );
}
