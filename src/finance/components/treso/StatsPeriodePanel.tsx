import { useMemo, useState } from "react";
import { Calculator, ChevronLeft, Download, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { euroK } from "@/finance/components/treso/Flottaison";
import {
  addDaysIso,
  addMonthsIso,
  fmtJour,
  fmtJourCourt,
  monthEndIso,
  monthStartIso,
} from "@/finance/lib/treso/dates";
import type { TresoTimeline } from "@/finance/lib/treso/engine";
import { resumePeriode } from "@/finance/lib/treso/resumeJour";
import { exportEncaissementsExcel } from "@/finance/lib/treso/csv";
import { CATEGORY_BY_ID, type FluxCategorie, type TresoFlux } from "@/finance/lib/treso/types";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  flux: TresoFlux[];
  timeline: TresoTimeline;
  today: string;
  horizonEnd: string;
  categorie: FluxCategorie | null;
  side: "right" | "bottom";
  /** Ouvre le panneau flux existant (édition) depuis une ligne du détail. */
  onOpenFlux?: (list: TresoFlux[]) => void;
};

type DetailSelection = {
  title: string;
  flux: TresoFlux[];
};

function signed(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${euroK(Math.abs(n))}`;
}

const PRESETS: Array<{
  id: string;
  label: string;
  range: (today: string, horizonEnd: string) => { debut: string; fin: string };
}> = [
  {
    id: "today",
    label: "Aujourd'hui",
    range: (today) => ({ debut: today, fin: today }),
  },
  {
    id: "7j",
    label: "7 jours",
    range: (today) => ({ debut: today, fin: addDaysIso(today, 6) }),
  },
  {
    id: "15j",
    label: "15 jours",
    range: (today) => ({ debut: today, fin: addDaysIso(today, 14) }),
  },
  {
    id: "mois",
    label: "Ce mois",
    range: (today) => ({ debut: today, fin: monthEndIso(today) }),
  },
  {
    id: "moisplein",
    label: "Mois entier",
    range: (today) => ({
      debut: monthStartIso(today),
      fin: monthEndIso(today),
    }),
  },
  {
    id: "moissuiv",
    label: "Mois prochain",
    range: (today) => {
      const start = monthStartIso(addMonthsIso(today, 1));
      return { debut: start, fin: monthEndIso(start) };
    },
  },
  {
    id: "horizon",
    label: "Jusqu'à la fin",
    range: (today, horizonEnd) => ({ debut: today, fin: horizonEnd }),
  },
];

function sortFlux(list: TresoFlux[]): TresoFlux[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || b.montant - a.montant);
}

export function StatsPeriodePanel({
  open,
  onClose,
  flux,
  timeline,
  today,
  horizonEnd,
  categorie,
  side,
  onOpenFlux,
}: Props) {
  const [debut, setDebut] = useState(today);
  const [fin, setFin] = useState(() => monthEndIso(today));
  const [detail, setDetail] = useState<DetailSelection | null>(null);

  const fluxFiltres = useMemo(
    () => (categorie ? flux.filter((f) => f.categorie === categorie) : flux),
    [flux, categorie],
  );

  const debutEff = debut <= fin ? debut : fin;
  const finEff = debut <= fin ? fin : debut;

  const resume = useMemo(
    () => resumePeriode(fluxFiltres, timeline, debutEff, finEff),
    [fluxFiltres, timeline, debutEff, finEff],
  );

  const detailSorted = useMemo(
    () => (detail ? sortFlux(detail.flux) : []),
    [detail],
  );

  function appliquerPreset(id: string) {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const r = preset.range(today, horizonEnd);
    setDebut(r.debut);
    setFin(r.fin > horizonEnd ? horizonEnd : r.fin);
    setDetail(null);
  }

  function showDetail(title: string, list: TresoFlux[]) {
    if (!list.length) return;
    setDetail({ title, flux: list });
  }

  function handleClose() {
    setDetail(null);
    onClose();
  }

  const wide = Boolean(detail) && side === "right";
  const mobileDetail = Boolean(detail) && side === "bottom";

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) handleClose();
      }}
    >
      <SheetContent
        side={side}
        className={cn(
          "flex flex-col overflow-hidden p-0 transition-[max-width] duration-300",
          side === "bottom"
            ? "max-h-[88dvh] rounded-t-2xl"
            : wide
              ? "w-full sm:max-w-3xl"
              : "w-full sm:max-w-md",
        )}
      >
        <SheetHeader className="shrink-0 border-b border-border/60 px-4 py-3 text-left">
          <SheetTitle className="flex items-center gap-2">
            <Calculator className="h-4 w-4" />
            Stats période
          </SheetTitle>
          <SheetDescription>
            Totaux encaissements / décaissements — clique pour voir le détail des flux.
            {categorie ? (
              <>
                {" "}
                Filtre actif :{" "}
                <span className="font-medium text-foreground">
                  {CATEGORY_BY_ID[categorie]?.label ?? categorie}
                </span>
                .
              </>
            ) : null}
          </SheetDescription>
        </SheetHeader>

        <div
          className={cn(
            "min-h-0 flex-1",
            wide ? "grid grid-cols-2 divide-x divide-border/60" : "flex flex-col",
          )}
        >
          {/* Panneau stats (masqué sur mobile quand le détail est ouvert) */}
          <div
            className={cn(
              "min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3",
              mobileDetail && "hidden",
            )}
          >
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => appliquerPreset(p.id)}
                  className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Du</span>
                <Input
                  type="date"
                  className="h-9 text-sm"
                  value={debut}
                  max={horizonEnd}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setDebut(e.target.value);
                    setDetail(null);
                  }}
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Au</span>
                <Input
                  type="date"
                  className="h-9 text-sm"
                  value={fin}
                  max={horizonEnd}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setFin(e.target.value);
                    setDetail(null);
                  }}
                />
              </label>
            </div>

            <p className="text-[11px] text-muted-foreground">
              {fmtJour(debutEff)} → {fmtJour(finEff)} · {resume.flux.length} flux
            </p>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/70 bg-muted/40 p-3 tabular-nums">
              <button
                type="button"
                className={cn(
                  "rounded-lg p-1.5 text-left transition-colors hover:bg-background/80",
                  detail?.title === "Encaissements" && "bg-background ring-1 ring-success/40",
                )}
                onClick={() =>
                  showDetail(
                    "Encaissements",
                    resume.flux.filter((f) => f.sens === "entree"),
                  )
                }
                disabled={!resume.entrees}
              >
                <p className="text-[11px] text-muted-foreground">Encaissements</p>
                <p
                  className={cn(
                    "text-lg font-bold",
                    resume.entrees ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {signed(resume.entrees)}
                </p>
              </button>
              <button
                type="button"
                className={cn(
                  "rounded-lg p-1.5 text-left transition-colors hover:bg-background/80",
                  detail?.title === "Décaissements" && "bg-background ring-1 ring-error/40",
                )}
                onClick={() =>
                  showDetail(
                    "Décaissements",
                    resume.flux.filter((f) => f.sens === "sortie"),
                  )
                }
                disabled={!resume.sorties}
              >
                <p className="text-[11px] text-muted-foreground">Décaissements</p>
                <p
                  className={cn(
                    "text-lg font-bold",
                    resume.sorties ? "text-error" : "text-muted-foreground",
                  )}
                >
                  {signed(-resume.sorties)}
                </p>
              </button>
              <div className="p-1.5">
                <p className="text-[11px] text-muted-foreground">Net</p>
                <p
                  className={cn(
                    "text-base font-semibold",
                    resume.net > 0 ? "text-success" : resume.net < 0 ? "text-error" : "",
                  )}
                >
                  {signed(resume.net)}
                </p>
              </div>
              <div className="p-1.5">
                <p className="text-[11px] text-muted-foreground">Solde fin</p>
                <p className="text-base font-semibold">
                  {resume.soldeFin != null ? euroK(resume.soldeFin) : "—"}
                </p>
              </div>
            </div>

            {resume.mois.length > 1 ? (
              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Par mois
                </h3>
                <ul className="overflow-hidden rounded-lg border border-border/70">
                  {resume.mois.map((m) => (
                    <li
                      key={m.monthKey}
                      className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 border-b border-border/50 px-2.5 py-2 text-xs last:border-b-0"
                    >
                      <button
                        type="button"
                        className="truncate text-left font-medium hover:underline"
                        onClick={() => {
                          setDebut(m.debut);
                          setFin(m.fin);
                          setDetail(null);
                        }}
                        title="Zoomer sur ce mois"
                      >
                        {m.label}
                      </button>
                      <button
                        type="button"
                        className="tabular-nums text-success hover:underline"
                        title="Détail encaissements"
                        onClick={() =>
                          showDetail(
                            `Encaissements · ${m.label}`,
                            resume.flux.filter(
                              (f) =>
                                f.sens === "entree" && f.date >= m.debut && f.date <= m.fin,
                            ),
                          )
                        }
                      >
                        {signed(m.entrees)}
                      </button>
                      <button
                        type="button"
                        className="tabular-nums text-error hover:underline"
                        title="Détail décaissements"
                        onClick={() =>
                          showDetail(
                            `Décaissements · ${m.label}`,
                            resume.flux.filter(
                              (f) =>
                                f.sens === "sortie" && f.date >= m.debut && f.date <= m.fin,
                            ),
                          )
                        }
                      >
                        {signed(-m.sorties)}
                      </button>
                      <span
                        className={cn(
                          "min-w-[3.5rem] text-right font-semibold tabular-nums",
                          m.net > 0 ? "text-success" : m.net < 0 ? "text-error" : "",
                        )}
                      >
                        {signed(m.net)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {resume.categories.length ? (
              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Par catégorie
                </h3>
                <ul className="overflow-hidden rounded-lg border border-border/70">
                  {resume.categories.slice(0, 12).map((c) => {
                    const title = CATEGORY_BY_ID[c.categorie]?.label ?? c.categorie;
                    const active =
                      detail?.title === title &&
                      detail.flux.length === c.flux.length;
                    return (
                      <li key={`${c.sens}-${c.categorie}`} className="last:border-b-0">
                        <button
                          type="button"
                          onClick={() => showDetail(title, c.flux)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 border-b border-border/50 px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted/50",
                            active && "bg-muted/70",
                          )}
                        >
                          <span className="min-w-0 truncate">
                            <span
                              className="mr-1.5 inline-block h-2 w-2 rounded-full"
                              style={{
                                background: CATEGORY_BY_ID[c.categorie]?.color ?? "#888",
                              }}
                            />
                            {title}
                            <span className="ml-1 text-muted-foreground">
                              · {c.flux.length}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 font-semibold tabular-nums",
                              c.sens === "entree" ? "text-success" : "text-error",
                            )}
                          >
                            {signed(c.sens === "entree" ? c.montant : -c.montant)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : (
              <p className="text-sm text-muted-foreground">Aucun flux sur cette période.</p>
            )}
          </div>

          {/* Panneau détail */}
          {detail ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Retour
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{detail.title}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {detailSorted.length} flux ·{" "}
                    {signed(
                      detailSorted.reduce(
                        (s, f) => s + (f.sens === "entree" ? f.montant : -f.montant),
                        0,
                      ),
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Fermer le détail"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="min-h-0 flex-1 overflow-y-auto">
                {detailSorted.map((f) => (
                  <li key={f.id} className="border-b border-border/40 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => onOpenFlux?.([f])}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted/60"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          background: CATEGORY_BY_ID[f.categorie]?.color ?? "#888",
                        }}
                      />
                      <span className="w-14 shrink-0 tabular-nums text-muted-foreground">
                        {fmtJourCourt(f.date)}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{f.libelle}</span>
                      <span
                        className={cn(
                          "shrink-0 font-semibold tabular-nums",
                          f.sens === "entree" ? "text-success" : "text-error",
                        )}
                      >
                        {f.sens === "entree" ? "+" : "−"}
                        {euroK(f.montant)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="shrink-0 space-y-2 border-t border-border/60 px-4 py-3">
          <Button
            type="button"
            className="w-full gap-2"
            disabled={!resume.entrees}
            onClick={() => {
              const { count, total } = exportEncaissementsExcel(
                resume.flux,
                debutEff,
                finEff,
              );
              toast.success("Encaissements exportés", {
                description: `${count} flux · ${euroK(total)} · ${debutEff} → ${finEff}`,
              });
            }}
          >
            <Download className="h-4 w-4" />
            Exporter les encaissements (Excel)
          </Button>
          <Button type="button" variant="outline" className="w-full" onClick={handleClose}>
            Fermer
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
