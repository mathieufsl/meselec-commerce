import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { euroK } from "@/finance/components/treso/Flottaison";
import { addMonthsIso, fmtJourCourt } from "@/finance/lib/treso/dates";
import type { Echeancier } from "@/finance/lib/treso/types";
import { cn } from "@/lib/utils";

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `ech-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const NATURE: Record<Echeancier["nature"], string> = {
  dette_sociale: "Dette sociale",
  cca: "Compte courant",
  autre: "Autre",
};

const NATURE_ORDER: Echeancier["nature"][] = ["dette_sociale", "cca", "autre"];

/** Quinze du mois prochain : date par défaut d'une première échéance. */
function premiereParDefaut(today: string): string {
  return addMonthsIso(today, 1, 15);
}

export function nouvelEcheancier(
  nature: Echeancier["nature"],
  today: string,
  patch: Partial<Echeancier> = {},
): Echeancier {
  return {
    id: uid(),
    nature,
    libelle: nature === "dette_sociale" ? "URSSAF" : nature === "cca" ? "C/C " : "",
    sens: "sortie",
    categorie: nature === "dette_sociale" ? "charges_sociales" : "emprunt",
    montant: 0,
    nbEcheances: 1,
    premiereDate: premiereParDefaut(today),
    periodiciteMois: 1,
    ...patch,
  };
}

/**
 * Un plan de paiement par ligne : « 23 594 € en 6 fois à partir du 15/12 ».
 * Les échéances apparaissent aussitôt dans l'agenda, déplaçables une à une.
 */
export function EcheanciersEditor({
  echeanciers,
  onChange,
  today,
  detteDeclaree,
}: {
  echeanciers: Echeancier[];
  onChange: (list: Echeancier[]) => void;
  today: string;
  /** Dette sociale connue (Pennylane / pilotage) pour pré-remplir les lignes. */
  detteDeclaree: Array<{ organism: string; amount: number }>;
}) {
  const set = (id: string, patch: Partial<Echeancier>) =>
    onChange(echeanciers.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const ajouter = (nature: Echeancier["nature"]) => {
    if (nature === "dette_sociale") {
      const deja = new Set(
        echeanciers.filter((e) => e.nature === "dette_sociale").map((e) => e.libelle),
      );
      const aAjouter = detteDeclaree.filter((d) => d.amount > 0 && !deja.has(d.organism));
      if (aAjouter.length) {
        onChange([
          ...echeanciers,
          ...aAjouter.map((d) =>
            nouvelEcheancier("dette_sociale", today, { libelle: d.organism, montant: d.amount }),
          ),
        ]);
        return;
      }
    }
    onChange([...echeanciers, nouvelEcheancier(nature, today)]);
  };
  const total = (n: Echeancier["nature"]) =>
    echeanciers.filter((e) => e.nature === n).reduce((s, e) => s + e.montant, 0);

  const groupes = NATURE_ORDER.map((nature) => ({
    nature,
    rows: echeanciers.filter((e) => e.nature === nature),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="space-y-3">
      {groupes.map(({ nature, rows }) => (
        <div key={nature} className="overflow-hidden rounded-lg border border-border/70">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-2.5 py-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {NATURE[nature]}
            </p>
            {total(nature) > 0 ? (
              <p className="text-[11px] font-medium tabular-nums text-foreground">
                {euroK(total(nature))}
              </p>
            ) : null}
          </div>
          <ul className="divide-y divide-border/50">
            {rows.map((e) => {
              const fin = addMonthsIso(
                e.premiereDate,
                (Math.max(1, e.nbEcheances) - 1) * Math.max(1, e.periodiciteMois),
                Number(e.premiereDate.slice(8, 10)) || 15,
              );
              return (
                <li key={e.id} className="space-y-1.5 px-2.5 py-2">
                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label="Libellé"
                      value={e.libelle}
                      onChange={(ev) => set(e.id, { libelle: ev.target.value })}
                      className="h-8 min-w-0 flex-1 border-0 bg-transparent px-0 text-sm font-medium shadow-none focus-visible:ring-0"
                    />
                    {e.nature !== "dette_sociale" ? (
                      <button
                        type="button"
                        onClick={() =>
                          set(e.id, {
                            sens: e.sens === "sortie" ? "entree" : "sortie",
                            categorie:
                              e.nature === "cca"
                                ? e.sens === "sortie"
                                  ? "apport"
                                  : "emprunt"
                                : e.categorie,
                          })
                        }
                        className={cn(
                          "h-7 shrink-0 rounded-full px-2 text-[10px] font-semibold",
                          e.sens === "sortie"
                            ? "bg-error-subtle text-error"
                            : "bg-success-subtle text-success",
                        )}
                        title="Sortie ou entrée"
                      >
                        {e.sens === "sortie" ? "Sortie" : "Entrée"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label="Supprimer l'échéancier"
                      onClick={() => onChange(echeanciers.filter((x) => x.id !== e.id))}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1.2fr)_auto_minmax(0,0.7fr)_auto_minmax(0,1.1fr)] items-center gap-1 text-[11px] text-muted-foreground">
                    <div className="relative">
                      <Input
                        aria-label="Montant total"
                        type="number"
                        inputMode="decimal"
                        value={e.montant || ""}
                        placeholder="0"
                        onChange={(ev) =>
                          set(e.id, { montant: Math.max(0, Number(ev.target.value) || 0) })
                        }
                        className="h-8 pr-6 text-right text-sm tabular-nums"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px]">
                        €
                      </span>
                    </div>
                    <span className="px-0.5">×</span>
                    <Input
                      aria-label="Nombre d'échéances"
                      type="number"
                      min={1}
                      value={e.nbEcheances}
                      onChange={(ev) =>
                        set(e.id, {
                          nbEcheances: Math.max(1, Math.round(Number(ev.target.value) || 1)),
                        })
                      }
                      className="h-8 text-right text-sm tabular-nums"
                    />
                    <span className="whitespace-nowrap px-0.5">dès</span>
                    <Input
                      aria-label="Première échéance"
                      type="date"
                      value={e.premiereDate}
                      onChange={(ev) =>
                        ev.target.value && set(e.id, { premiereDate: ev.target.value })
                      }
                      className="h-8 text-sm"
                    />
                  </div>
                  {e.montant > 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      {e.nbEcheances > 1
                        ? `${euroK(e.montant / e.nbEcheances)} / échéance → ${fmtJourCourt(fin)}`
                        : `Une fois le ${fmtJourCourt(e.premiereDate)}`}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="flex flex-wrap gap-1.5">
        {NATURE_ORDER.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => ajouter(n)}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-foreground/30 hover:bg-muted hover:text-foreground"
          >
            <Plus className="h-3 w-3" />
            {NATURE[n]}
          </button>
        ))}
      </div>
    </div>
  );
}
