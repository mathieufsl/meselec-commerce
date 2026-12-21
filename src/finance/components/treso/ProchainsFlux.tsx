import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { addDaysIso, fmtJour } from "@/finance/lib/treso/dates";
import { euroK } from "@/finance/components/treso/Flottaison";
import type { TresoTimeline } from "@/finance/lib/treso/engine";
import { CATEGORY_BY_ID, STATUT_OPACITY, type TresoFlux } from "@/finance/lib/treso/types";

const HORIZONS_DESKTOP = [
  { jours: 7, label: "7 j" },
  { jours: 30, label: "30 j" },
  { jours: 90, label: "90 j" },
];

const HORIZONS_MOBILE = [
  { jours: 3, label: "72 h" },
  { jours: 7, label: "7 j" },
  { jours: 30, label: "30 j" },
];

/** Échéancier des flux à venir, jour par jour, avec le solde du soir. */
export function ProchainsFlux({
  flux,
  timeline,
  today,
  seuil,
  onSelect,
  defaultLimit = 12,
  maxHeightClass,
  /** Téléphone : horizons courts + lignes plus hautes. */
  mobile = false,
  defaultHorizon,
  title,
}: {
  flux: TresoFlux[];
  timeline: TresoTimeline;
  today: string;
  seuil: number;
  onSelect: (f: TresoFlux) => void;
  /** Bandeau compact en haut de page : liste plus courte au départ. */
  defaultLimit?: number;
  /** Limite la hauteur de la liste (reste visible sans repousser le reste de la page). */
  maxHeightClass?: string;
  mobile?: boolean;
  defaultHorizon?: number;
  title?: string;
}) {
  const horizons = mobile ? HORIZONS_MOBILE : HORIZONS_DESKTOP;
  const [horizon, setHorizon] = useState(defaultHorizon ?? (mobile ? 3 : 30));
  const [limit, setLimit] = useState(defaultLimit);

  const jours = useMemo(() => {
    const fin = addDaysIso(today, horizon);
    const byDate = new Map<string, TresoFlux[]>();
    for (const f of flux) {
      if (f.source === "banque" || f.statut === "realise" || f.date < today || f.date > fin)
        continue;
      const arr = byDate.get(f.date) ?? [];
      arr.push(f);
      byDate.set(f.date, arr);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => {
        const i = timeline.indexByDate.get(date);
        return {
          date,
          list: list.sort((a, b) => b.montant - a.montant),
          net: list.reduce((s, f) => s + (f.sens === "entree" ? f.montant : -f.montant), 0),
          solde: i != null ? timeline.days[i]!.solde : null,
        };
      });
  }, [flux, timeline, today, horizon]);

  const totals = jours.reduce(
    (s, j) => {
      for (const f of j.list) {
        if (f.sens === "entree") s.in += f.montant;
        else s.out += f.montant;
      }
      return s;
    },
    { in: 0, out: 0 },
  );

  let shown = 0;

  return (
    <div className="rounded-xl border border-border/70 bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2.5">
        <h2 className="text-sm font-semibold">{title ?? "Prochains flux"}</h2>
        <span className="text-xs tabular-nums text-muted-foreground">
          <span className="text-success">+{euroK(totals.in)}</span> ·{" "}
          <span className="text-error">−{euroK(totals.out)}</span>
        </span>
        <div className="ml-auto flex rounded-lg bg-muted p-0.5">
          {horizons.map((h) => (
            <button
              key={h.jours}
              type="button"
              onClick={() => {
                setHorizon(h.jours);
                setLimit(defaultLimit);
              }}
              className={cn(
                "rounded-md font-medium",
                mobile ? "min-h-9 px-2.5 py-1.5 text-xs" : "px-2 py-0.5 text-xs",
                horizon === h.jours ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {h.label}
            </button>
          ))}
        </div>
      </div>
      {jours.length ? (
        <ul
          className={cn(
            "divide-y divide-border/50",
            maxHeightClass && "overflow-y-auto",
            maxHeightClass,
          )}
        >
          {jours.map((j) => {
            if (shown >= limit) return null;
            const visibles = j.list.slice(0, Math.max(1, limit - shown));
            shown += visibles.length;
            return (
              <li key={j.date} className={cn("px-3", mobile ? "py-2.5" : "py-1.5")}>
                <div className="flex items-baseline gap-2 text-xs">
                  <span className={cn("font-semibold", mobile && "text-sm")}>
                    {fmtJour(j.date)}
                  </span>
                  <span className="ml-auto text-muted-foreground">solde le soir</span>
                  {j.solde != null ? (
                    <span
                      className={cn(
                        "w-20 text-right font-semibold tabular-nums",
                        mobile && "text-sm",
                        j.solde < 0 ? "text-error" : j.solde < seuil ? "text-warning" : "",
                      )}
                    >
                      {euroK(j.solde)}
                    </span>
                  ) : null}
                </div>
                <ul className="mt-0.5">
                  {visibles.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(f)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-1 text-left hover:bg-muted active:bg-muted",
                          mobile ? "min-h-11 py-2 text-sm" : "py-1 text-xs",
                        )}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            background: CATEGORY_BY_ID[f.categorie]?.color,
                            opacity: STATUT_OPACITY[f.statut],
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate">{f.libelle}</span>
                        <span
                          className={cn(
                            "w-24 shrink-0 text-right font-semibold tabular-nums",
                            f.sens === "entree" ? "text-success" : "text-error",
                          )}
                        >
                          {f.sens === "entree" ? "+" : "−"}
                          {euroK(f.montant)}
                        </span>
                      </button>
                    </li>
                  ))}
                  {visibles.length < j.list.length ? (
                    <li className="px-1 text-[11px] text-muted-foreground">
                      + {j.list.length - visibles.length} autres ce jour
                    </li>
                  ) : null}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 py-3 text-xs text-muted-foreground">Aucun flux sur cette période.</p>
      )}
      {jours.reduce((s, j) => s + j.list.length, 0) > limit ? (
        <button
          type="button"
          onClick={() => setLimit((l) => l + 20)}
          className={cn(
            "w-full border-t border-border/60 font-medium text-primary hover:bg-muted/50",
            mobile ? "min-h-11 py-2.5 text-sm" : "py-1.5 text-xs",
          )}
        >
          Afficher plus
        </button>
      ) : null}
    </div>
  );
}
