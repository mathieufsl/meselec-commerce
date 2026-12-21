import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { euroK } from "@/finance/components/treso/Flottaison";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  addDaysIso,
  addMonthsIso,
  diffDays,
  fmtJourCourt,
  mondayIso,
  monthEndIso,
  monthStartIso,
} from "@/finance/lib/treso/dates";
import type { TresoTimeline } from "@/finance/lib/treso/engine";
import {
  ALL_CATEGORIES,
  CATEGORY_BY_ID,
  type FluxCategorie,
  type FluxSens,
  type TresoFlux,
} from "@/finance/lib/treso/types";

type Periode = "semaine" | "quinzaine" | "mois";

const PERIODES: Array<{
  id: Periode;
  label: string;
  labelCourt: string;
  jours: number;
  lignes: number;
  h: string;
}> = [
  { id: "semaine", label: "1 semaine", labelCourt: "7 j", jours: 7, lignes: 9, h: "min-h-60" },
  { id: "quinzaine", label: "15 jours", labelCourt: "15 j", jours: 14, lignes: 4, h: "min-h-28" },
  { id: "mois", label: "1 mois", labelCourt: "Mois", jours: 0, lignes: 2, h: "min-h-20" },
];

/** Libellés courts du calendrier : le nom et le montant tiennent sur une ligne. */
const COURT: Partial<Record<FluxCategorie, string>> = {
  marche_public: "Public",
  prive: "Privé",
  sous_traitance: "S-trait.",
  affacturage: "Factor",
  charges_sociales: "Charges",
  fournisseurs: "Fourn.",
  sous_traitants: "S-trait.",
  emprunt: "Emprunt",
  investissement: "Invest.",
};

const nomCourt = (c: FluxCategorie) => COURT[c] ?? CATEGORY_BY_ID[c]?.label ?? c;

const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const NB_SEMAINES = 15;

/** Chips prioritaires téléphone (le reste passe dans « Autres »). */
const MOBILE_CATS_PRIORITE: FluxCategorie[] = [
  "affacturage",
  "fournisseurs",
  "salaires",
  "charges_sociales",
];

type Ligne = { categorie: FluxCategorie; sens: FluxSens; montant: number };

function grouper(list: TresoFlux[]): Ligne[] {
  const byKey = new Map<string, Ligne>();
  for (const f of list) {
    const key = `${f.sens}|${f.categorie}`;
    const l = byKey.get(key) ?? { categorie: f.categorie, sens: f.sens, montant: 0 };
    l.montant += f.montant;
    byKey.set(key, l);
  }
  return [...byKey.values()].sort((a, b) =>
    a.sens === b.sens ? b.montant - a.montant : a.sens === "entree" ? -1 : 1,
  );
}

function libelleSemaine(lundi: string): string {
  const jeudi = addDaysIso(lundi, 3);
  const debutAnnee = `${jeudi.slice(0, 4)}-01-01`;
  return `S${Math.floor(diffDays(jeudi, debutAnnee) / 7) + 1}`;
}

function LignesJour({
  lignes,
  max,
  weekEnd,
  onCategorie,
  date,
}: {
  lignes: Ligne[];
  max: number;
  weekEnd?: boolean;
  onCategorie: (c: FluxCategorie, date: string) => void;
  date: string;
}) {
  return (
    <>
      {lignes.slice(0, max).map((l) => {
        const cat = CATEGORY_BY_ID[l.categorie];
        return (
          <span
            key={`${l.sens}|${l.categorie}`}
            title={`${cat?.label} ${euroK(l.montant)} · cliquer pour filtrer`}
            onClick={(e) => {
              e.stopPropagation();
              onCategorie(l.categorie, date);
            }}
            className={cn(
              "flex items-center gap-1 rounded-sm px-0.5 text-sm leading-5 hover:bg-muted md:text-xs md:leading-[18px]",
              weekEnd && "flex-wrap",
            )}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full md:h-1.5 md:w-1.5"
              style={{ background: cat?.color }}
            />
            <span
              className={cn(
                "min-w-0 flex-1",
                weekEnd ? "basis-[60%] whitespace-nowrap" : "truncate",
              )}
            >
              {nomCourt(l.categorie)}
            </span>
            <span
              className={cn(
                "ml-auto shrink-0 whitespace-nowrap font-semibold tabular-nums",
                l.sens === "entree" ? "text-success" : "text-error",
              )}
            >
              {l.sens === "entree" ? "+" : "−"}
              {euroK(l.montant)}
            </span>
          </span>
        );
      })}
      {lignes.length > max ? (
        <span className="text-[11px] text-muted-foreground">+ {lignes.length - max} autres</span>
      ) : null}
    </>
  );
}

/** Vue calendaire du quotidien : semaines, jours et catégories, lisibles sans survol. */
export function AgendaTreso({
  flux,
  fluxTous,
  timeline,
  today,
  start,
  end,
  selected,
  categorie,
  onCategorie,
  onSelectJour,
}: {
  flux: TresoFlux[];
  /** Sans filtre : les onglets gardent toutes les catégories. */
  fluxTous: TresoFlux[];
  timeline: TresoTimeline;
  today: string;
  start: string;
  end: string;
  selected: string;
  categorie: FluxCategorie | null;
  /** date renseignée : le filtre vient d'un clic sur une ligne de ce jour. */
  onCategorie: (c: FluxCategorie | null, date?: string) => void;
  onSelectJour: (date: string) => void;
}) {
  const isMobile = useIsMobile();
  const [periode, setPeriode] = useState<Periode>("quinzaine");
  const [debut, setDebut] = useState(() => mondayIso(selected));
  const stripRef = useRef<HTMLDivElement>(null);
  const def = PERIODES.find((p) => p.id === periode)!;

  // Téléphone : une semaine par défaut (grille 15 j / mois trop dense).
  useEffect(() => {
    if (!isMobile) return;
    setPeriode((p) => (p === "quinzaine" ? "semaine" : p));
  }, [isMobile]);

  useEffect(() => {
    if (periode === "mois") return;
    setDebut((d) =>
      selected >= d && selected <= addDaysIso(d, def.jours - 1) ? d : mondayIso(selected),
    );
  }, [selected, periode, def.jours]);

  const byDate = useMemo(() => {
    const m = new Map<string, TresoFlux[]>();
    for (const f of flux) {
      const arr = m.get(f.date) ?? [];
      arr.push(f);
      m.set(f.date, arr);
    }
    return m;
  }, [flux]);

  const soldeDe = (date: string): number | null => {
    const i = timeline.indexByDate.get(date);
    return i != null && i >= timeline.debutIdx ? (timeline.days[i]?.solde ?? null) : null;
  };

  const categories = useMemo(() => {
    const presentes = new Set(fluxTous.map((f) => f.categorie));
    return ALL_CATEGORIES.filter((c) => presentes.has(c.id));
  }, [fluxTous]);

  const [autresOuverts, setAutresOuverts] = useState(false);
  const categoriesMobile = useMemo(() => {
    const prio = MOBILE_CATS_PRIORITE.filter((id) => categories.some((c) => c.id === id));
    const autres = categories.filter((c) => !MOBILE_CATS_PRIORITE.includes(c.id));
    return { prio, autres };
  }, [categories]);

  const moisCourant = periode === "mois" ? selected.slice(0, 7) : null;
  const grilleDebut = moisCourant ? mondayIso(`${moisCourant}-01`) : debut;
  const grilleFin = moisCourant
    ? addDaysIso(mondayIso(monthEndIso(`${moisCourant}-01`)), 6)
    : addDaysIso(debut, def.jours - 1);
  const jours = useMemo(() => {
    const out: string[] = [];
    for (let d = grilleDebut; d <= grilleFin; d = addDaysIso(d, 1)) out.push(d);
    return out;
  }, [grilleDebut, grilleFin]);

  const titre = moisCourant
    ? new Date(`${moisCourant}-01T12:00:00Z`).toLocaleDateString("fr-FR", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : `Du ${fmtJourCourt(grilleDebut)} au ${fmtJourCourt(grilleFin)}`;

  const semaines = useMemo(() => {
    const lundiActif = mondayIso(selected);
    const ancre = mondayIso(today);
    const offset = Math.floor(diffDays(lundiActif, ancre) / 7);
    const premier = offset < -2 || offset >= NB_SEMAINES - 2 ? offset - 2 : -2;
    return Array.from({ length: NB_SEMAINES }, (_, i) => addDaysIso(ancre, (premier + i) * 7));
  }, [selected, today]);

  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [selected, semaines]);

  const pointBasSemaine = (lundi: string): number | null => {
    let bas: number | null = null;
    for (let i = 0; i < 7; i++) {
      const s = soldeDe(addDaysIso(lundi, i));
      if (s != null && (bas == null || s < bas)) bas = s;
    }
    return bas;
  };

  const premierJourAvecFlux = (de: string, a: string): string => {
    for (let d = de; d <= a; d = addDaysIso(d, 1)) if (byDate.has(d)) return d;
    return de;
  };

  const decaler = (sens: 1 | -1) => {
    if (periode === "mois") {
      const m = addMonthsIso(monthStartIso(selected), sens, 1);
      if (m > end || monthEndIso(m) < start) return;
      onSelectJour(premierJourAvecFlux(m, monthEndIso(m)));
      return;
    }
    const d = addDaysIso(debut, sens * def.jours);
    if (d > end || addDaysIso(d, def.jours - 1) < start) return;
    setDebut(d);
    onSelectJour(premierJourAvecFlux(d, addDaysIso(d, def.jours - 1)));
  };

  const totalPeriode = useMemo(() => {
    if (!categorie) return null;
    let net = 0;
    let n = 0;
    for (const d of jours) {
      if (moisCourant && d.slice(0, 7) !== moisCourant) continue;
      for (const f of byDate.get(d) ?? []) {
        net += f.sens === "entree" ? f.montant : -f.montant;
        n += 1;
      }
    }
    return { net, n };
  }, [categorie, jours, moisCourant, byDate]);

  const joursMobiles = useMemo(
    () =>
      jours.filter((d) => {
        if (moisCourant && d.slice(0, 7) !== moisCourant) return false;
        if (d < start || d > end) return false;
        return true;
      }),
    [jours, moisCourant, start, end],
  );

  return (
    <div className="space-y-3">
      <div
        ref={stripRef}
        className="scrollbar-none flex snap-x snap-mandatory gap-1.5 overflow-x-auto rounded-xl border border-border/70 bg-card p-1.5"
      >
        {semaines.map((lundi) => {
          const bas = pointBasSemaine(lundi);
          const active = selected >= lundi && selected <= addDaysIso(lundi, 6);
          return (
            <button
              key={lundi}
              type="button"
              data-active={active ? "true" : undefined}
              title={`Semaine du ${fmtJourCourt(lundi)} : point bas`}
              onClick={() => onSelectJour(premierJourAvecFlux(lundi, addDaysIso(lundi, 6)))}
              className={cn(
                "min-w-[4.25rem] shrink-0 snap-center rounded-lg px-2 py-1.5 text-center transition-colors hover:bg-muted/60",
                active && "bg-primary/10 ring-2 ring-inset ring-primary",
              )}
            >
              <span className="block text-[11px] text-muted-foreground">
                {libelleSemaine(lundi)}
              </span>
              <span
                className={cn(
                  "block whitespace-nowrap text-xs font-semibold tabular-nums",
                  bas != null && bas < 0 && "text-error",
                  bas == null && "text-muted-foreground",
                )}
              >
                {bas != null ? euroK(bas) : "—"}
              </span>
            </button>
          );
        })}
      </div>

      <section className="min-w-0 overflow-hidden rounded-xl border border-border/70 bg-card">
        <div className="flex flex-col gap-2 border-b border-border/60 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold first-letter:uppercase">{titre}</h2>
            {categorie && totalPeriode ? (
              <span className="text-xs tabular-nums text-muted-foreground">
                {CATEGORY_BY_ID[categorie]?.label} : {totalPeriode.net > 0 ? "+" : "−"}
                {euroK(Math.abs(totalPeriode.net))} · {totalPeriode.n} ligne
                {totalPeriode.n > 1 ? "s" : ""}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-lg bg-muted p-0.5">
              {PERIODES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={periode === p.id}
                  onClick={() => {
                    setPeriode(p.id);
                    setDebut(mondayIso(selected));
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-xs font-medium md:px-2 md:py-1",
                    "min-h-9 md:min-h-0",
                    periode === p.id ? "bg-card shadow-sm" : "text-muted-foreground",
                  )}
                >
                  <span className="sm:hidden">{p.labelCourt}</span>
                  <span className="hidden sm:inline">{p.label}</span>
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0 md:h-7 md:w-7"
              aria-label="Période précédente"
              onClick={() => decaler(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 px-3 text-xs md:h-7 md:px-2"
              onClick={() => onSelectJour(today)}
            >
              Aujourd&apos;hui
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0 md:h-7 md:w-7"
              aria-label="Période suivante"
              onClick={() => decaler(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Desktop : toutes les catégories */}
        <div className="scrollbar-none hidden gap-x-4 overflow-x-auto border-b border-border/60 px-3 pt-1.5 md:flex">
          {[null, ...categories.map((c) => c.id)].map((id) => {
            const on = categorie === id;
            return (
              <button
                key={id ?? "toutes"}
                type="button"
                aria-pressed={on}
                onClick={() => onCategorie(id)}
                className={cn(
                  "-mb-px shrink-0 whitespace-nowrap border-b-2 pb-1.5 text-xs transition-colors",
                  on
                    ? "border-primary font-semibold text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {id ? CATEGORY_BY_ID[id]?.label : "Toutes"}
              </button>
            );
          })}
        </div>

        {/* Mobile : 4 chips + Autres */}
        <div className="flex flex-col gap-1.5 border-b border-border/60 px-3 py-2 md:hidden">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={categorie == null}
              onClick={() => {
                onCategorie(null);
                setAutresOuverts(false);
              }}
              className={cn(
                "min-h-9 rounded-full px-3 text-xs font-medium",
                categorie == null
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              Toutes
            </button>
            {categoriesMobile.prio.map((id) => {
              const on = categorie === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    onCategorie(id);
                    setAutresOuverts(false);
                  }}
                  className={cn(
                    "min-h-9 rounded-full px-3 text-xs font-medium",
                    on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {nomCourt(id)}
                </button>
              );
            })}
            {categoriesMobile.autres.length ? (
              <button
                type="button"
                aria-expanded={autresOuverts}
                onClick={() => setAutresOuverts((v) => !v)}
                className={cn(
                  "min-h-9 rounded-full px-3 text-xs font-medium",
                  autresOuverts ||
                    (categorie != null && categoriesMobile.autres.some((c) => c.id === categorie))
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground",
                )}
              >
                Autres
                {categoriesMobile.autres.length > 0 ? ` (${categoriesMobile.autres.length})` : ""}
              </button>
            ) : null}
          </div>
          {autresOuverts ? (
            <div className="flex flex-wrap gap-1.5 pb-0.5">
              {categoriesMobile.autres.map((c) => {
                const on = categorie === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onCategorie(c.id)}
                    className={cn(
                      "min-h-9 rounded-full px-3 text-xs font-medium",
                      on ? "bg-primary text-primary-foreground" : "bg-muted/80 text-foreground",
                    )}
                  >
                    {nomCourt(c.id)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Mobile : liste jour par jour, pouce-friendly */}
        <div className="divide-y divide-border/60 md:hidden">
          {joursMobiles.map((d) => {
            const lignes = grouper(byDate.get(d) ?? []);
            const solde = soldeDe(d);
            const aujourdhui = d === today;
            const net = (byDate.get(d) ?? []).reduce(
              (s, f) => s + (f.sens === "entree" ? f.montant : -f.montant),
              0,
            );
            return (
              <button
                key={d}
                type="button"
                aria-pressed={d === selected}
                onClick={() => onSelectJour(d)}
                className={cn(
                  "flex w-full flex-col gap-1.5 px-3 py-3.5 text-left transition-colors active:bg-muted/70",
                  d === selected && "bg-primary/5",
                  solde != null && solde < 0 && d >= today && "bg-error/5",
                  d < today && "opacity-80",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "rounded-md px-2 py-1 text-sm font-semibold tabular-nums",
                        aujourdhui
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground",
                      )}
                    >
                      {fmtJourCourt(d)}
                    </span>
                    {lignes.length ? (
                      <span
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          net > 0
                            ? "text-success"
                            : net < 0
                              ? "text-error"
                              : "text-muted-foreground",
                        )}
                      >
                        {net > 0 ? "+" : net < 0 ? "−" : ""}
                        {euroK(Math.abs(net))}
                      </span>
                    ) : (
                      <span className="text-sm text-muted-foreground">Rien de prévu</span>
                    )}
                  </span>
                  {solde != null ? (
                    <span
                      className={cn(
                        "shrink-0 text-sm font-bold tabular-nums",
                        solde < 0 && "text-error",
                      )}
                    >
                      {euroK(solde)}
                    </span>
                  ) : null}
                </span>
                {lignes.length ? (
                  <span className="flex flex-col gap-1">
                    <LignesJour lignes={lignes} max={5} onCategorie={onCategorie} date={d} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Desktop / tablette : grille calendaire */}
        <div className="hidden min-w-0 overflow-x-auto md:block">
          <div className="grid min-w-[640px] grid-cols-[repeat(5,minmax(0,1fr))_repeat(2,minmax(0,0.65fr))] gap-px border-t border-border/60 bg-border">
            {JOURS.map((j) => (
              <div
                key={j}
                className="bg-muted px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
              >
                {j}
              </div>
            ))}
            {jours.map((d) => {
              const lignes = grouper(byDate.get(d) ?? []);
              const solde = soldeDe(d);
              const aujourdhui = d === today;
              const horsMois = moisCourant != null && d.slice(0, 7) !== moisCourant;
              const horsHorizon = d < start || d > end;
              const weekEnd = [5, 6].includes(diffDays(d, mondayIso(d)));
              return (
                <button
                  key={d}
                  type="button"
                  disabled={horsHorizon}
                  aria-pressed={d === selected}
                  aria-label={`${fmtJourCourt(d)}${solde != null ? `, solde ${euroK(solde)}` : ""}, ${lignes.length} catégories`}
                  onClick={() => onSelectJour(d)}
                  className={cn(
                    "flex min-w-0 flex-col items-stretch gap-0.5 bg-card p-1.5 text-left transition-colors hover:bg-muted/50",
                    def.h,
                    (weekEnd || d < today) && "bg-muted/25",
                    solde != null && solde < 0 && d >= today && "bg-error/5",
                    horsMois && "opacity-45",
                    d === selected && "bg-primary/5 ring-2 ring-inset ring-primary",
                  )}
                >
                  <span className="mb-0.5 flex items-center justify-between gap-1 border-b border-border/50 pb-0.5">
                    <span
                      title={aujourdhui ? "Aujourd'hui" : undefined}
                      className={cn(
                        "rounded px-1 text-xs font-semibold tabular-nums",
                        aujourdhui && "bg-primary text-primary-foreground",
                      )}
                    >
                      {Number(d.slice(8, 10))}
                    </span>
                    {solde != null && (lignes.length > 0 || aujourdhui) ? (
                      <span
                        className={cn(
                          "whitespace-nowrap text-xs font-bold tabular-nums",
                          solde < 0 && "text-error",
                        )}
                      >
                        {euroK(solde)}
                      </span>
                    ) : null}
                  </span>
                  <LignesJour
                    lignes={lignes}
                    max={def.lignes}
                    weekEnd={weekEnd}
                    onCategorie={onCategorie}
                    date={d}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
