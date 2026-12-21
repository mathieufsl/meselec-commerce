import {
  Fragment,
  forwardRef,
  startTransition,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ArrowDownRight, ArrowUpRight, CalendarSearch, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fmtJourCourt } from "@/finance/lib/treso/dates";
import {
  RECHERCHE_TYPES,
  construireIndexRecherche,
  rechercher,
  type RechercheEntite,
  type RechercheResultat,
  type RechercheTon,
  type RechercheType,
} from "@/finance/lib/treso/search";
import type { TresoFlux } from "@/finance/lib/treso/types";

const PAGE = 50;

const TON_CLASS: Record<RechercheTon, string> = {
  ok: "bg-success/10 text-success",
  attente: "bg-warning/10 text-warning",
  alerte: "bg-error/10 text-error",
  neutre: "bg-muted text-muted-foreground",
};

const TYPE_LABEL = Object.fromEntries(RECHERCHE_TYPES.map((t) => [t.id, t.label])) as Record<
  RechercheType,
  string
>;

function fmtMontant(n: number): string {
  return `${n.toLocaleString("fr-FR", {
    minimumFractionDigits: Math.abs(n % 1) > 0.004 ? 2 : 0,
    maximumFractionDigits: 2,
  })} €`;
}

function fmtDate(iso: string | undefined, today: string): string {
  if (!iso) return "";
  const d = iso.slice(0, 10);
  return d.slice(0, 4) === today.slice(0, 4)
    ? fmtJourCourt(d)
    : `${fmtJourCourt(d)} ${d.slice(0, 4)}`;
}

function estChampSaisie(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return Boolean(
    el &&
    (el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      el.isContentEditable),
  );
}

export type RechercheTresoHandle = {
  focus: () => void;
};

/**
 * Recherche unique de la Gestion tréso (clients, fournisseurs, salariés, banque, saisies).
 * Raccourcis : « / » (hors champ) ou ⌘K / Ctrl+K.
 */
export const RechercheTreso = forwardRef<
  RechercheTresoHandle,
  {
    entites: RechercheEntite[];
    flux: TresoFlux[];
    today: string;
    start: string;
    end: string;
    multiSociete: boolean;
    /** false quand un panneau est ouvert : « / » et ⌘K sont ignorés. */
    raccourciActif: boolean;
    onOpenFlux: (list: TresoFlux[]) => void;
    /** Recentre la frise sur une date. */
    onFocusDate: (date: string) => void;
    /** Ouvre le panneau détail d'une affaire CA projeté (date / factor). */
    onOpenCaProjete?: (societeCode: string, projectId: string) => void;
    /**
     * En-tête app : champ visible qui occupe la largeur disponible,
     * résultats en liste sous le champ.
     */
    compact?: boolean;
  }
>(function RechercheTreso(
  {
    entites,
    flux,
    today,
    start,
    end,
    multiSociete,
    raccourciActif,
    onOpenFlux,
    onFocusDate,
    onOpenCaProjete,
    compact = false,
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelPosRef = useRef<{ top: number; left: number; width: number } | null>(null);
  const [saisie, setSaisie] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(0);
  const [limite, setLimite] = useState(PAGE);
  const [filtre, setFiltre] = useState<RechercheType | null>(null);
  const [detail, setDetail] = useState<RechercheResultat | null>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );

  useImperativeHandle(ref, () => ({
    focus: () => {
      setOuvert(true);
      // Laisser le panneau compact devenir visible avant le focus.
      requestAnimationFrame(() => inputRef.current?.focus());
    },
  }));

  // Index gardé entre ouvertures ; reconstruit seulement si les données changent.
  const [index, setIndex] = useState<ReturnType<typeof construireIndexRecherche> | null>(null);
  const indexKeyRef = useRef<string>("");
  useEffect(() => {
    // Invalide si le jeu de données a changé (nouvelle sync / saisie).
    const key = `${today}|${flux.length}|${entites.map((e) => e.code).join(",")}|${entites.reduce((s, e) => s + (e.store.bankTransactions?.length ?? 0) + e.store.supplierInvoices.length + e.store.clientInvoices.length, 0)}`;
    if (key !== indexKeyRef.current) {
      indexKeyRef.current = key;
      setIndex(null);
    }
  }, [entites, flux, today]);
  useEffect(() => {
    if (!ouvert || index) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      const next = construireIndexRecherche(entites, flux, today);
      if (cancelled) return;
      startTransition(() => setIndex(next));
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [ouvert, index, entites, flux, today]);
  const requete = useDeferredValue(saisie);
  const enCours = saisie.trim().length >= 2;
  const rechercheEnRetard = enCours && (!index || requete.trim() !== saisie.trim());
  const fluxById = useMemo(() => new Map(flux.map((f) => [f.id, f])), [flux]);
  const resultats = useMemo(
    () => (index && requete.trim().length >= 2 ? rechercher(index, requete, today) : []),
    [index, requete, today],
  );
  const comptes = useMemo(() => {
    const c = new Map<RechercheType, number>();
    for (const r of resultats) c.set(r.type, (c.get(r.type) ?? 0) + 1);
    return c;
  }, [resultats]);
  const filtres = useMemo(
    () => (filtre ? resultats.filter((r) => r.type === filtre) : resultats),
    [resultats, filtre],
  );
  const groupes = useMemo(() => {
    const visibles = filtres.slice(0, limite);
    return RECHERCHE_TYPES.map((t) => ({
      ...t,
      items: visibles.filter((r) => r.type === t.id),
    })).filter((g) => g.items.length);
  }, [filtres, limite]);
  const ordre = useMemo(() => groupes.flatMap((g) => g.items), [groupes]);

  useEffect(() => {
    setActif(0);
    setLimite(PAGE);
  }, [requete, filtre]);
  useEffect(() => {
    if (filtre && !comptes.get(filtre)) setFiltre(null);
  }, [comptes, filtre]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${actif}"]`)?.scrollIntoView({ block: "nearest" });
  }, [actif]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey;
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
      if (!cmdK && !slash) return;
      if (!raccourciActif) return;
      if (slash && estChampSaisie(e.target)) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      setOuvert(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [raccourciActif]);

  useLayoutEffect(() => {
    if (!ouvert) {
      panelPosRef.current = null;
      setPanelPos(null);
      return;
    }
    let raf = 0;
    const place = () => {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const width = Math.min(44 * 16, Math.max(r.width, window.innerWidth - 24));
      let left = r.left + r.width / 2 - width / 2;
      left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
      const next = { top: r.bottom + 4, left, width };
      const prev = panelPosRef.current;
      if (
        prev &&
        Math.abs(prev.top - next.top) < 0.5 &&
        Math.abs(prev.left - next.left) < 0.5 &&
        Math.abs(prev.width - next.width) < 0.5
      ) {
        return;
      }
      panelPosRef.current = next;
      setPanelPos(next);
    };
    const placeRaf = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    place();
    window.addEventListener("resize", placeRaf);
    window.addEventListener("scroll", placeRaf, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", placeRaf);
      window.removeEventListener("scroll", placeRaf, true);
    };
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (boxRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOuvert(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [ouvert]);

  const fluxLies = (r: RechercheResultat) =>
    r.fluxIds.map((id) => fluxById.get(id)).filter((f): f is TresoFlux => Boolean(f));

  const dansFrise = (d: string) => d >= start && d <= end;

  const choisir = (r: RechercheResultat | undefined) => {
    if (!r) return;
    setOuvert(false);
    inputRef.current?.blur();
    if (r.caProjectId && onOpenCaProjete) {
      onOpenCaProjete(r.societeCode, r.caProjectId);
      return;
    }
    if (r.href) {
      window.location.assign(r.href);
      return;
    }
    const lies = fluxLies(r);
    if (r.ouvrirDirect && lies.length) {
      if (dansFrise(lies[0]!.date)) onFocusDate(lies[0]!.date);
      onOpenFlux(lies);
      return;
    }
    setDetail(r);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOuvert(true);
      setActif((i) => Math.min(i + 1, Math.max(0, ordre.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActif((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (ouvert) choisir(ordre[actif]);
      else setOuvert(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (ouvert) setOuvert(false);
      else if (saisie) setSaisie("");
      else inputRef.current?.blur();
    }
  };

  const detailLies = detail ? fluxLies(detail) : [];

  return (
    <div ref={boxRef} className={cn("relative min-w-0", compact && "w-full")}>
      <div className="relative w-full min-w-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={ouvert && enCours}
          aria-controls="recherche-treso-liste"
          aria-label="Rechercher dans la trésorerie"
          autoComplete="off"
          spellCheck={false}
          placeholder="Client, CA projeté, salarié, facture, montant…"
          className={cn(
            "h-9 bg-card pl-8 pr-16 [&::-webkit-search-cancel-button]:hidden",
            compact && "w-full border-border/80",
          )}
          value={saisie}
          onChange={(e) => {
            setSaisie(e.target.value);
            setOuvert(true);
          }}
          onFocus={() => setOuvert(true)}
          onKeyDown={onKeyDown}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {saisie ? (
            <button
              type="button"
              className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSaisie("");
                inputRef.current?.focus();
              }}
              aria-label="Effacer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="hidden rounded border border-border bg-muted px-1.5 text-[10px] font-medium text-muted-foreground sm:inline">
              /
            </kbd>
          )}
        </div>
      </div>

      {ouvert && panelPos
        ? createPortal(
            <div
              ref={listRef}
              id="recherche-treso-liste"
              role="listbox"
              style={{
                position: "fixed",
                top: panelPos.top,
                left: panelPos.left,
                width: panelPos.width,
              }}
              className="z-[80] max-h-[min(70dvh,32rem)] overflow-y-auto overflow-x-hidden rounded-xl border border-border/70 bg-popover text-popover-foreground shadow-lg"
              onMouseDown={(e) => e.preventDefault()}
            >
              {!enCours ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">
                  Tapez un nom (client, fournisseur, salarié), un n° de facture, un chantier ou un
                  montant (ex. 1021 ou 1 021,80). Prévu et passé, factures payées comprises.
                </p>
              ) : !index || (rechercheEnRetard && !resultats.length) ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">Recherche…</p>
              ) : !resultats.length ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">
                  Aucun résultat pour « {saisie.trim()} ».
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-2 py-1.5">
                    {[
                      { id: null, label: "Tout", n: resultats.length },
                      ...RECHERCHE_TYPES.map((t) => ({ ...t, n: comptes.get(t.id) ?? 0 })),
                    ]
                      .filter((t) => t.n > 0)
                      .map((t) => (
                        <button
                          key={t.id ?? "tout"}
                          type="button"
                          onClick={() => setFiltre(t.id)}
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
                            filtre === t.id
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t.label} <span className="tabular-nums opacity-70">{t.n}</span>
                        </button>
                      ))}
                  </div>
                  <div className="max-h-[min(calc(100dvh-22rem),28rem)] overflow-y-auto py-1">
                    {groupes.map((g) => (
                      <Fragment key={g.id}>
                        <p className="px-3 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {g.label}
                        </p>
                        {g.items.map((r) => {
                          const idx = ordre.indexOf(r);
                          return (
                            <ResultatLigne
                              key={r.id}
                              r={r}
                              idx={idx}
                              actif={idx === actif}
                              today={today}
                              multiSociete={multiSociete}
                              onHover={() => setActif(idx)}
                              onClick={() => choisir(r)}
                            />
                          );
                        })}
                      </Fragment>
                    ))}
                    {filtres.length > limite ? (
                      <div className="px-2 pt-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 w-full text-xs"
                          onClick={() => setLimite((l) => l + PAGE)}
                        >
                          Voir plus ({filtres.length - limite} restants)
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </>
              )}
            </div>,
            document.body,
          )
        : null}

      <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        {detail ? (
          <DialogContent className="max-w-md gap-3 p-5">
            <DialogHeader>
              <DialogDescription className="text-xs">
                {detail.nature} · {TYPE_LABEL[detail.type]} · {detail.societeCode}
              </DialogDescription>
              <DialogTitle className="text-base leading-snug">{detail.titre}</DialogTitle>
            </DialogHeader>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={cn(
                  "text-xl font-bold tabular-nums",
                  detail.sens === "entree" ? "text-success" : "text-error",
                )}
              >
                {detail.sens === "entree" ? "+" : "−"}
                {fmtMontant(detail.montant)}
              </span>
              <span
                className={cn("rounded-md px-2 py-0.5 text-xs font-medium", TON_CLASS[detail.ton])}
              >
                {detail.statut}
              </span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {detail.detail ? (
                <>
                  <dt className="text-muted-foreground">Détail</dt>
                  <dd>{detail.detail}</dd>
                </>
              ) : null}
              {detail.numero ? (
                <>
                  <dt className="text-muted-foreground">N° facture</dt>
                  <dd>{detail.numero}</dd>
                </>
              ) : null}
              {detail.dateFacture ? (
                <>
                  <dt className="text-muted-foreground">Date de facture</dt>
                  <dd>{fmtDate(detail.dateFacture, today)}</dd>
                </>
              ) : null}
              {detail.echeance ? (
                <>
                  <dt className="text-muted-foreground">Échéance</dt>
                  <dd>{fmtDate(detail.echeance, today)}</dd>
                </>
              ) : null}
              {detail.montantTotal != null ? (
                <>
                  <dt className="text-muted-foreground">Montant TTC</dt>
                  <dd className="tabular-nums">{fmtMontant(detail.montantTotal)}</dd>
                  <dt className="text-muted-foreground">Reste dû</dt>
                  <dd className="tabular-nums">{fmtMontant(detail.resteDu ?? 0)}</dd>
                </>
              ) : (
                <>
                  <dt className="text-muted-foreground">Date</dt>
                  <dd>{fmtDate(detail.date, today)}</dd>
                </>
              )}
            </dl>

            {detailLies.length ? (
              <div className="space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {detail.type === "banque"
                    ? "Opérations du jour dans la frise"
                    : detail.type === "salarie"
                      ? "Prochains paiements"
                      : "Dans la frise"}
                </p>
                <ul className="divide-y divide-border/50 rounded-lg border border-border/70">
                  {detailLies.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-muted/50"
                        onClick={() => {
                          setDetail(null);
                          if (dansFrise(f.date)) onFocusDate(f.date);
                          onOpenFlux(detail.type === "banque" ? detailLies : [f]);
                        }}
                      >
                        <span className="w-14 shrink-0 tabular-nums text-muted-foreground">
                          {fmtDate(f.date, today)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{f.libelle}</span>
                        <span
                          className={cn(
                            "shrink-0 font-semibold tabular-nums",
                            f.sens === "entree" ? "text-success" : "text-error",
                          )}
                        >
                          {f.sens === "entree" ? "+" : "−"}
                          {fmtMontant(f.montant)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : detail.type === "client" || detail.type === "fournisseur" ? (
              <p className="text-xs text-muted-foreground">
                {detail.statut === "Archivée"
                  ? "Facture archivée dans Pennylane : exclue du prévisionnel."
                  : detail.statut === "Avoir à imputer"
                    ? "Avoir non imputé : déduit des prochaines factures ouvertes de ce fournisseur dans le prévisionnel."
                    : detail.resteDu && detail.resteDu > 0.005
                      ? "Facture ouverte mais absente de la frise (écartée du prévisionnel, voir « factures écartées » sous la frise)."
                      : detail.statut === "Paiement préparé"
                        ? "Payée dans Pennylane, mais aucun virement trouvé en banque : virement préparé, pas encore sorti ? Gardée au prévisionnel jusqu'au débit."
                        : detail.reglement
                          ? `Réglée le ${fmtJourCourt(detail.reglement.date)} : « ${detail.reglement.libelle} » (${fmtMontant(detail.reglement.montant)}).`
                          : detail.type === "fournisseur"
                            ? "Payée dans Pennylane ; aucun virement à son nom ni à son montant en banque (carte, autre compte ou paiement groupé)."
                            : "Facture soldée : elle n'est plus dans le prévisionnel ; son règlement figure dans les mouvements bancaires."}
              </p>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              {detail.type === "salarie" ? (
                <Button asChild variant="outline" size="sm" className="h-8">
                  <a href="/finance/postes/social">Prévisionnel social</a>
                </Button>
              ) : null}
              {dansFrise(detail.date) ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5"
                  onClick={() => {
                    onFocusDate(detail.date);
                    setDetail(null);
                  }}
                >
                  <CalendarSearch className="h-3.5 w-3.5" />
                  Voir le {fmtDate(detail.date, today)} sur la frise
                </Button>
              ) : null}
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
});

function ResultatLigne({
  r,
  idx,
  actif,
  today,
  multiSociete,
  onHover,
  onClick,
}: {
  r: RechercheResultat;
  idx: number;
  actif: boolean;
  today: string;
  multiSociete: boolean;
  onHover: () => void;
  onClick: () => void;
}) {
  const Fleche = r.sens === "entree" ? ArrowUpRight : ArrowDownRight;
  return (
    <button
      type="button"
      role="option"
      aria-selected={actif}
      data-idx={idx}
      onMouseMove={onHover}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
        actif ? "bg-accent text-accent-foreground" : "hover:bg-muted/50",
      )}
    >
      <Fleche
        className={cn("h-3.5 w-3.5 shrink-0", r.sens === "entree" ? "text-success" : "text-error")}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{r.titre}</span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {[
            r.nature,
            r.detail,
            r.dateFacture ? `émise ${fmtDate(r.dateFacture, today)}` : undefined,
            r.echeance ? `éch. ${fmtDate(r.echeance, today)}` : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {multiSociete ? (
        <span className="hidden shrink-0 rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground sm:inline">
          {r.societeCode}
        </span>
      ) : null}
      <span
        className={cn(
          "hidden shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium sm:inline",
          TON_CLASS[r.ton],
        )}
      >
        {r.statut}
      </span>
      <span
        className={cn(
          "w-16 shrink-0 text-right tabular-nums",
          r.date >= today ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {fmtDate(r.date, today)}
      </span>
      <span
        className={cn(
          "w-24 shrink-0 text-right font-semibold tabular-nums",
          r.sens === "entree" ? "text-success" : "text-error",
        )}
      >
        {r.sens === "entree" ? "+" : "−"}
        {fmtMontant(r.montant)}
      </span>
    </button>
  );
}
