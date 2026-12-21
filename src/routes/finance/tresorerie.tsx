import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { uid } from "@/finance/lib/format";
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  Cloud,
  CloudOff,
  HardHat,
  LayoutGrid,
  LayoutList,
  Plus,
  Settings2,
  Upload,
  Waves,
} from "lucide-react";
import { AppShell } from "@/finance/components/daf/AppShell";
import { AgendaTreso } from "@/finance/components/treso/AgendaTreso";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Flottaison,
  TensionCard,
  ZOOM_PX,
  euroK,
  presetForPx,
  type ZoomPreset,
} from "@/finance/components/treso/Flottaison";
import { FluxPanel, type PanelTarget } from "@/finance/components/treso/FluxPanel";
import { FluxTable } from "@/finance/components/treso/FluxTable";
import {
  GrilleMensuelle,
  type GrilleCellContext,
} from "@/finance/components/treso/GrilleMensuelle";
import { PilotageDuJour } from "@/finance/components/treso/PilotageDuJour";
import { PanneauFiabilite, VoyantFiabilite } from "@/finance/components/treso/Fiabilite";
import { controlesFiabilite } from "@/finance/lib/treso/fiabilite";
import { ProchainsFlux } from "@/finance/components/treso/ProchainsFlux";
import { TresoMobileBar } from "@/finance/components/treso/TresoMobileBar";
import {
  RechercheTreso,
  type RechercheTresoHandle,
} from "@/finance/components/treso/RechercheTreso";
import { MenuOutilsTreso } from "@/finance/components/treso/FraicheurPennylane";
import { ReglagesPanel } from "@/finance/components/treso/ReglagesPanel";
import { StatsPeriodePanel } from "@/finance/components/treso/StatsPeriodePanel";
import { SuggestionsAffairesPanel } from "@/finance/components/treso/SuggestionsAffairesPanel";
import { suggestionsPipelineAffaires } from "@/finance/lib/treso/pipelineAffaires";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSwipeDeuxDoigts } from "@/finance/hooks/useSwipeDeuxDoigts";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { getDafStoreForCode, useDafStore } from "@/finance/lib/dafStore";
import { cn } from "@/lib/utils";
import { addDaysIso, diffDays, fmtJourCourt, isoToday } from "@/finance/lib/treso/dates";
import {
  buildTresoContext,
  buildTresoModel,
  classifyClient,
  computeProjectionStats,
  creancesDouteuses,
  delaiForType,
  detailReserve,
  runScenario,
  scenarioParams,
  type EntiteInput,
} from "@/finance/lib/treso/engine";
import { exportFluxCsv, exportFluxExcel, importFluxCsv } from "@/finance/lib/treso/csv";
import {
  deleteManuel,
  getTresoEntite,
  loadTresoFromCloud,
  mergeForecastManuels,
  saveManuel,
  saveManuels,
  saveReglages,
  setAjustement,
  setHorsEnveloppe,
  setManuelEnveloppe,
  useTresoCloudStatus,
  useTresoRevision,
} from "@/finance/lib/treso/tresoStore";
import { FORECAST_MANUELS_OCT_NOV } from "@/finance/data/forecastManuelsOctNov.generated";
import { applyDecaissementAlignement } from "@/finance/lib/treso/alignementDecaissements";
import {
  fluxIdCaProjete,
  resolveCaProjetePanel,
  resumeCaProjete,
} from "@/finance/lib/treso/caProjete";
import { planFactorisation } from "@/finance/lib/treso/factorisables";
import { periodeDe, resumePeriode } from "@/finance/lib/treso/resumeJour";
import {
  ALL_CATEGORIES,
  FAMILLES,
  type FluxCategorie,
  type TresoFlux,
  type TresoReglages,
} from "@/finance/lib/treso/types";

type TresoSearch = { vue?: "agenda" | "frise" | "tableau" | "grille"; controle?: boolean };

export const Route = createFileRoute("/finance/tresorerie")({
  validateSearch: (search: Record<string, unknown>): TresoSearch => {
    const v = search["vue"];
    const out: TresoSearch = {};
    if (v === "agenda" || v === "frise" || v === "tableau" || v === "grille") out.vue = v;
    if (
      search["controle"] === true ||
      search["controle"] === "1" ||
      search["controle"] === "true"
    ) {
      out.controle = true;
    }
    return out;
  },
  component: TresoreriePage,
});

const GHOST_COLORS = { pessimiste: "var(--flot-red)", optimiste: "#04a957" } as const;

function TresoreriePage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <AppShell
      title="Gestion tréso"
      flush
      headerSlot
      contentClassName="flex flex-col overflow-hidden"
    >
      {mounted ? (
        <GestionTreso />
      ) : (
        <div className="h-[520px] animate-pulse rounded-xl bg-muted/50" />
      )}
    </AppShell>
  );
}

function GestionTreso() {
  const isMobile = useIsMobile();
  const dafStore = useDafStore();
  const tresoRev = useTresoRevision();
  const cloud = useTresoCloudStatus();
  const { societes, selectedSocieteIds } = useCompanySelection();
  const search = Route.useSearch();
  const today = useMemo(() => isoToday(), []);
  const ctx = useMemo(() => buildTresoContext(today), [today]);

  const allCodes = useMemo(() => societes.filter((s) => s.actif).map((s) => s.code), [societes]);
  const codes = useMemo(() => {
    const sel = societes.filter((x) => selectedSocieteIds.includes(x.id)).map((x) => x.code);
    return sel.length ? sel : allCodes.slice(0, 1);
  }, [societes, selectedSocieteIds, allCodes]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Cloud d'abord : sinon l'alignement local est écrasé par daf_treso_flux.
      await loadTresoFromCloud(codes);
      if (cancelled) return;
      mergeForecastManuels(
        FORECAST_MANUELS_OCT_NOV.filter(
          (m) =>
            m.id !== "fcst:MESELEC:601000000:2026-11" &&
            m.id !== "fcst:MESELEC:601000000:2026-12" &&
            m.id !== "fcst:MESELEC:622602000:2026-11",
        ),
      );
      // Alignement silencieux (plus de toast à chaque ouverture).
      if (!cancelled) applyDecaissementAlignement("MESELEC");
    })();
    return () => {
      cancelled = true;
    };
  }, [codes]);

  /* ---- Modèle ---- */
  const entites: EntiteInput[] = useMemo(
    () =>
      codes.map((code) => {
        const store = getDafStoreForCode(code);
        const t = getTresoEntite(code, store.settings.alertTresoThreshold);
        return {
          code,
          store,
          reglages: t.reglages,
          manuels: t.manuels,
          ajustements: t.ajustements,
        };
      }),
    // dafStore / tresoRev : invalident le cache quand Pennylane ou la saisie change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [codes, dafStore, tresoRev],
  );
  const reglagesByCode = useMemo(
    () =>
      Object.fromEntries(entites.map((e) => [e.code, e.reglages])) as Record<string, TresoReglages>,
    [entites],
  );
  const model = useMemo(() => buildTresoModel(entites, ctx), [entites, ctx]);

  /* ---- Aperçu de glisser ---- */
  const [preview, setPreview] = useState<{ ids: Set<string>; delta: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fluxForCalc = useMemo(() => {
    if (!preview || !preview.delta) return model.baseFlux;
    return model.baseFlux.map((f) => {
      if (!preview.ids.has(f.id)) return f;
      let date = addDaysIso(f.date, preview.delta);
      if (date < today) date = today;
      return { ...f, date };
    });
  }, [model, preview, today]);

  /* ---- Scénarios ---- */
  const [ghostOn, setGhostOn] = useState({ pessimiste: true, optimiste: false });
  const firstReglages = entites[0]?.reglages;
  const [vue, setVue] = useState<"agenda" | "frise" | "tableau" | "grille">(
    () => search["vue"] ?? "agenda",
  );
  useEffect(() => {
    if (search["vue"]) setVue(search["vue"]);
  }, [search["vue"]]);
  // Téléphone : démarrer sur l'agenda (frise / grille / tableau via le menu).
  useEffect(() => {
    if (!isMobile || search["vue"]) return;
    setVue("agenda");
  }, [isMobile, search["vue"]]);

  const base = useMemo(
    () =>
      firstReglages
        ? runScenario(model, fluxForCalc, scenarioParams("base", firstReglages), reglagesByCode)
        : null,
    [model, fluxForCalc, firstReglages, reglagesByCode],
  );
  const ghosts = useMemo(() => {
    // Fantômes uniquement sur la frise : évite un 2e runScenario (~coût modèle) en agenda.
    if (vue !== "frise" || !firstReglages) return [];
    return (["pessimiste", "optimiste"] as const)
      .filter((k) => ghostOn[k])
      .map((k) => ({
        id: k,
        label: k === "pessimiste" ? "Pessimiste" : "Optimiste",
        color: GHOST_COLORS[k],
        days: runScenario(model, fluxForCalc, scenarioParams(k, firstReglages), reglagesByCode)
          .timeline.days,
      }));
  }, [model, fluxForCalc, firstReglages, reglagesByCode, ghostOn, vue]);

  /* ---- Actions ---- */
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  // Jour (ou période) cliqué à l'ouverture : le résumé y reste même si les flux sont décalés.
  const [panelPeriode, setPanelPeriode] = useState<{ debut: string; fin: string } | null>(null);
  /** Contexte case grille F : préremplit « Ajouter » (compte / mois / sens). */
  const [grilleAddCtx, setGrilleAddCtx] = useState<GrilleCellContext | null>(null);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [reglagesFocus, setReglagesFocus] = useState<"echeanciers" | null>(null);
  const [reglagesCode, setReglagesCode] = useState(codes[0] ?? "MESELEC");
  const [statsOpen, setStatsOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  /** Après un détail ouvert depuis Stats période : rouvrir Stats à la fermeture du panneau flux. */
  const revenirAuxStats = useRef(false);
  const [jour, setJour] = useState(today);
  const [categorie, setCategorie] = useState<FluxCategorie | null>(null);
  const [tensionsOuvertes, setTensionsOuvertes] = useState(false);
  const [px, setPx] = useState(ZOOM_PX.mois);
  const [recenterKey, setRecenterKey] = useState(0);
  const [recenterDate, setRecenterDate] = useState<string | undefined>();
  const fileRef = useRef<HTMLInputElement>(null);
  const rechercheRef = useRef<RechercheTresoHandle>(null);

  const findManuel = useCallback(
    (f: TresoFlux) =>
      f.source === "manuel"
        ? getTresoEntite(f.societeCode).manuels.find((m) => m.id === f.editId)
        : undefined,
    [],
  );

  const showFlux = useCallback(
    (list: TresoFlux[]) => {
      if (list.length === 1) {
        const f = list[0]!;
        const m = findManuel(f);
        if (m)
          return setPanel({
            kind: "manuel",
            manuel: m,
            enveloppe: f.enveloppe,
            pipeline: f.pipeline,
          });
        const refId = f.editId;
        const adj = getTresoEntite(f.societeCode).ajustements[refId];
        const hasAdj =
          adj &&
          Object.entries(adj).some(([k, v]) => k !== "refId" && k !== "societeCode" && v != null);
        return setPanel({ kind: "calcule", flux: [f], ajustement: hasAdj ? adj : undefined });
      }
      setPanel({ kind: "calcule", flux: list });
    },
    [findManuel],
  );
  // Écrans du panneau quittés par un clic à l'intérieur : le bouton retour y ramène.
  const [retour, setRetour] = useState<PanelTarget[]>([]);
  useEffect(() => {
    if (!panel) setRetour([]);
  }, [panel]);
  const ouvrirDepuisPanneau = useCallback(
    (list: TresoFlux[]) => {
      if (panel && panel.kind !== "nouveau") setRetour((r) => [...r, panel]);
      showFlux(list);
    },
    [panel, showFlux],
  );
  const revenir = useCallback(() => {
    const prev = retour[retour.length - 1];
    if (!prev) return;
    setRetour(retour.slice(0, -1));
    setPanel(prev);
  }, [retour]);

  const openFlux = useCallback(
    (list: TresoFlux[]) => {
      revenirAuxStats.current = false;
      setRetour([]);
      setGrilleAddCtx(null);
      const periode = periodeDe(list);
      setPanelPeriode(periode);
      if (periode?.debut === periode?.fin && periode) setJour(periode.debut);
      showFlux(list);
    },
    [showFlux],
  );

  const fermerPanneauFlux = useCallback(() => {
    setPanel(null);
    setPanelPeriode(null);
    setGrilleAddCtx(null);
    if (revenirAuxStats.current) {
      revenirAuxStats.current = false;
      setStatsOpen(true);
    }
  }, []);

  /** Clic case F de la grille : toujours le panneau détail (+ Ajouter), même vide. */
  const openGrilleCell = useCallback((list: TresoFlux[], context?: GrilleCellContext) => {
    revenirAuxStats.current = false;
    setStatsOpen(false);
    setRetour([]);
    setGrilleAddCtx(context ?? null);
    if (context) {
      setPanelPeriode({ debut: context.monthStart, fin: context.monthEnd });
      setJour(context.date);
    } else {
      const periode = periodeDe(list);
      setPanelPeriode(periode);
    }
    setPanel({ kind: "calcule", flux: list });
  }, []);

  const buildCaProjeteTarget = useCallback(
    (societeCode: string, projectId: string): PanelTarget | null => {
      const store = getDafStoreForCode(societeCode);
      const reglages = getTresoEntite(societeCode).reglages;
      const data = resolveCaProjetePanel(
        societeCode,
        projectId,
        store.projectedCaSnapshot,
        reglages,
        classifyClient,
      );
      if (!data) return null;
      const fluxId = fluxIdCaProjete(societeCode, projectId, data.monthKey);
      const flux = (base?.flux ?? []).filter(
        (f) => f.editId === fluxId || f.id === fluxId || f.id.startsWith(`${fluxId}#`),
      );
      return { kind: "ca_projete", ...data, flux };
    },
    [base],
  );

  const openCaProjete = useCallback(
    (societeCode: string, projectId: string) => {
      revenirAuxStats.current = false;
      setStatsOpen(false);
      setRetour([]);
      setGrilleAddCtx(null);
      const target = buildCaProjeteTarget(societeCode, projectId);
      if (!target || target.kind !== "ca_projete") {
        toast.message("Affaire introuvable dans le CA projeté synchronisé.");
        return;
      }
      setPanelPeriode({
        debut: `${target.monthKey}-01`,
        fin: target.dateEncaissement,
      });
      setJour(target.dateEncaissement);
      setPanel(target);
      if (vue === "frise") {
        setRecenterDate(target.dateEncaissement);
        setRecenterKey((k) => k + 1);
      }
    },
    [buildCaProjeteTarget, vue],
  );

  const patchCaProjete = useCallback(
    (
      societeCode: string,
      projectId: string,
      patch: {
        dateEncaissement?: string | null;
        affacture?: boolean | null;
        pipelineMois?: string | null;
        pipelineAccepte?: boolean | null;
        pipelineMontantHt?: number | null;
      },
    ) => {
      const prev = getTresoEntite(societeCode).reglages;
      const cur = { ...(prev.caProjeteParams?.[projectId] ?? {}) };
      if ("dateEncaissement" in patch) {
        if (patch.dateEncaissement) cur.dateEncaissement = patch.dateEncaissement;
        else delete cur.dateEncaissement;
      }
      if ("affacture" in patch) {
        if (patch.affacture == null) delete cur.affacture;
        else cur.affacture = patch.affacture;
      }
      if ("pipelineMois" in patch) {
        if (patch.pipelineMois) cur.pipelineMois = patch.pipelineMois;
        else delete cur.pipelineMois;
      }
      if ("pipelineAccepte" in patch) {
        if (patch.pipelineAccepte == null) delete cur.pipelineAccepte;
        else cur.pipelineAccepte = patch.pipelineAccepte;
      }
      if ("pipelineMontantHt" in patch) {
        if (patch.pipelineMontantHt != null && patch.pipelineMontantHt >= 0) {
          cur.pipelineMontantHt = patch.pipelineMontantHt;
        } else delete cur.pipelineMontantHt;
      }
      const caProjeteParams = { ...prev.caProjeteParams };
      if (
        cur.dateEncaissement ||
        cur.affacture != null ||
        cur.pipelineMois ||
        cur.pipelineAccepte != null ||
        cur.pipelineMontantHt != null
      ) {
        caProjeteParams[projectId] = cur;
      } else delete caProjeteParams[projectId];

      const clientsAffactures = { ...prev.clientsAffactures };
      if (patch.affacture != null) {
        const store = getDafStoreForCode(societeCode);
        const project = store.projectedCaSnapshot
          ? resolveCaProjetePanel(
              societeCode,
              projectId,
              store.projectedCaSnapshot,
              prev,
              classifyClient,
            )
          : null;
        const client = project?.client?.trim();
        if (client) clientsAffactures[client] = patch.affacture;
      }

      saveReglages(societeCode, { caProjeteParams, clientsAffactures });
    },
    [],
  );

  const ouvrirJour = useCallback(
    (date: string, cat: FluxCategorie | null = categorie) => {
      setRetour([]);
      setJour(date);
      setPanelPeriode({ debut: date, fin: date });
      showFlux((base?.flux ?? []).filter((f) => f.date === date && (!cat || f.categorie === cat)));
    },
    [base, categorie, showFlux],
  );

  const joursAvecFlux = useCallback(
    (cat: FluxCategorie | null) =>
      [
        ...new Set(
          (base?.flux ?? []).filter((f) => !cat || f.categorie === cat).map((f) => f.date),
        ),
      ].sort(),
    [base],
  );

  const choisirCategorie = useCallback(
    (cat: FluxCategorie | null, date?: string) => {
      const next = cat === categorie ? null : cat;
      setCategorie(next);
      const dates = joursAvecFlux(next);
      const cible = date ?? dates.find((d) => d >= jour) ?? dates.at(-1) ?? jour;
      ouvrirJour(cible, next);
    },
    [categorie, joursAvecFlux, jour, ouvrirJour],
  );

  // Le détail du prochain jour avec des flux est affiché d'emblée, sauf sur téléphone.
  const detailInitial = useRef(false);
  const cleSocietes = codes.join("|");
  useEffect(() => {
    detailInitial.current = false;
    setPanel(null);
    setPanelPeriode(null);
    setCategorie(null);
  }, [cleSocietes]);

  // Bureau : la barre d'outils vit dans l'en-tête de l'application.
  const [enteteSlot, setEnteteSlot] = useState<HTMLElement | null>(null);
  // Dock 380px + agenda : seulement à partir de xl, sinon overlay (évite la superposition).
  const [assezLargePourDock, setAssezLargePourDock] = useState(false);
  useEffect(() => {
    const mqEntete = window.matchMedia("(min-width: 1024px)");
    const mqDock = window.matchMedia("(min-width: 1280px)");
    const maj = () => {
      setEnteteSlot(mqEntete.matches ? document.getElementById("daf-header-slot") : null);
      setAssezLargePourDock(mqDock.matches);
    };
    maj();
    mqEntete.addEventListener("change", maj);
    mqDock.addEventListener("change", maj);
    return () => {
      mqEntete.removeEventListener("change", maj);
      mqDock.removeEventListener("change", maj);
    };
  }, []);

  // Agenda / frise seulement : ouvrir le détail du prochain jour. Pas sur grille / tableau.
  useEffect(() => {
    if (detailInitial.current || !base || window.innerWidth < 768) return;
    if (vue === "grille" || vue === "tableau") return;
    detailInitial.current = true;
    const prochain = joursAvecFlux(null).find((d) => d >= today);
    if (prochain) ouvrirJour(prochain);
  }, [base, joursAvecFlux, ouvrirJour, today, vue]);

  // Panneau CA projeté : rafraîchir après patch date / factor.
  useEffect(() => {
    if (panel?.kind !== "ca_projete" || !base) return;
    const next = buildCaProjeteTarget(panel.societeCode, panel.projectId);
    if (!next) {
      setPanel(null);
      return;
    }
    const prev = panel;
    if (
      next.kind === "ca_projete" &&
      (next.affacture !== prev.affacture ||
        next.dateEncaissement !== prev.dateEncaissement ||
        next.caProjeteMoisHt !== prev.caProjeteMoisHt ||
        next.flux.length !== prev.flux.length ||
        next.flux.some(
          (f, i) =>
            f.id !== prev.flux[i]?.id ||
            f.date !== prev.flux[i]?.date ||
            f.montant !== prev.flux[i]?.montant,
        ))
    ) {
      setPanel(next);
    }
  }, [panel, base, buildCaProjeteTarget, tresoRev]);

  // Garde le panneau synchronisé quand un ajustement recalcule le(s) flux.
  useEffect(() => {
    if (panel?.kind !== "calcule" || !base) return;

    // Case F grille : resynchronise la liste du compte/mois tant qu'on n'a pas
    // cliqué une ligne (sinon on écraserait le détail avec toute la liste).
    if (grilleAddCtx && retour.length === 0) {
      const compte = (grilleAddCtx.compte || "").trim().toUpperCase().replace(/\s+/g, "");
      const fresh = base.flux.filter((f) => {
        if (f.date < grilleAddCtx.monthStart || f.date > grilleAddCtx.monthEnd) return false;
        if (f.statut === "realise" || f.source === "banque") return false;
        if (compte) {
          const fc = (f.compte || "").trim().toUpperCase().replace(/\s+/g, "");
          if (fc && (fc === compte || fc.startsWith(compte) || compte.startsWith(fc))) return true;
          return f.sens === grilleAddCtx.sens && f.categorie === grilleAddCtx.categorie;
        }
        return f.sens === grilleAddCtx.sens;
      });
      const changed =
        fresh.length !== panel.flux.length ||
        fresh.some((f, i) => {
          const p = panel.flux[i];
          return !p || f.id !== p.id || f.date !== p.date || f.montant !== p.montant;
        });
      if (changed) setPanel({ kind: "calcule", flux: fresh });
      return;
    }

    if (!panel.flux.length) return;
    const ids = panel.flux.map((f) => f.id);
    const byId = new Map(base.flux.map((f) => [f.id, f]));
    const fresh = ids.map((id) => byId.get(id)).filter((f): f is TresoFlux => Boolean(f));
    if (!fresh.length) {
      setPanel(panelPeriode ? { kind: "calcule", flux: [] } : null);
      return;
    }
    if (fresh.length === 1) {
      const f = fresh[0]!;
      const prev = panel.flux[0];
      const refId = f.editId;
      const adj =
        getTresoEntite(f.societeCode).ajustements[refId] ??
        getTresoEntite(f.societeCode).ajustements[f.id];
      const hasAdj =
        adj &&
        Object.entries(adj).some(([k, v]) => k !== "refId" && k !== "societeCode" && v != null);
      if (
        !prev ||
        f.date !== prev.date ||
        f.statut !== prev.statut ||
        f.categorie !== prev.categorie ||
        f.affacture !== prev.affacture ||
        f.typeClient !== prev.typeClient ||
        Boolean(hasAdj) !== Boolean(panel.ajustement)
      )
        setPanel({ kind: "calcule", flux: [f], ajustement: hasAdj ? adj : undefined });
      return;
    }
    const changed =
      fresh.length !== panel.flux.length ||
      fresh.some((f, i) => {
        const p = panel.flux[i];
        return !p || f.id !== p.id || f.date !== p.date || f.montant !== p.montant;
      });
    if (changed) setPanel({ kind: "calcule", flux: fresh });
  }, [base, panel, panelPeriode, grilleAddCtx, retour.length]);

  const onMoveFlux = useCallback(
    (ids: string[], delta: number, commit: boolean) => {
      if (!commit) {
        setPreview({ ids: new Set(ids), delta });
        return;
      }
      setPreview(null);
      if (!delta) return;
      for (const id of ids) {
        const f = model.baseFlux.find((x) => x.id === id);
        if (!f || !f.draggable) continue;
        let date = addDaysIso(f.date, delta);
        if (date < today) date = today;
        const m = findManuel(f);
        if (m && m.recurrence === "ponctuel") saveManuel({ ...m, date });
        else setAjustement(f.societeCode, f.id, { date });
      }
      const f0 = model.baseFlux.find((x) => x.id === ids[0]);
      toast.success(
        `${ids.length > 1 ? `${ids.length} flux déplacés` : (f0?.libelle ?? "Flux déplacé")} : ${delta > 0 ? "+" : ""}${delta} j`,
        {
          action: {
            label: "Annuler",
            onClick: () => {
              for (const id of ids) {
                const f = model.baseFlux.find((x) => x.id === id);
                if (!f) continue;
                const m = findManuel(f);
                if (m && m.recurrence === "ponctuel") saveManuel({ ...m, date: f.date });
                else
                  setAjustement(f.societeCode, f.id, {
                    date: f.date === f.dateOrigine ? undefined : f.date,
                  });
              }
            },
          },
        },
      );
    },
    [model, today, findManuel],
  );

  const onImport = async (file: File) => {
    const text = await file.text();
    const code = codes[0] ?? "MESELEC";
    const res = importFluxCsv(text, code, today);
    if (!res.flux.length) {
      toast.error("Aucun flux reconnu dans ce fichier (colonnes date + montant attendues).");
      return;
    }
    saveManuels(res.flux);
    toast.success(
      `${res.flux.length} flux importés dans ${code} (${res.format === "pennylane" ? "export Pennylane" : "relevé bancaire"})${res.ignored ? ` · ${res.ignored} lignes ignorées` : ""}`,
    );
  };

  /* ---- Données affichées ---- */
  const tl = base?.timeline;

  /** Export contrôle : `/finance/tresorerie?controle=1` → fichier fixe dans Téléchargements. */
  const controleExported = useRef(false);
  useEffect(() => {
    if (!search["controle"] || !base || !tl || controleExported.current) return;
    controleExported.current = true;
    const debut = "2026-11-14";
    const fin = "2026-12-31";
    const flux = base.flux.filter((f) => f.date >= debut && f.date <= fin);
    exportFluxExcel(flux, tl.days, "controle-nov-dec");
    toast.success("Export contrôle téléchargé", {
      description: `${flux.length} flux du ${debut} au ${fin}`,
    });
  }, [search["controle"], base, tl]);

  const douteuses = useMemo(
    () => entites.flatMap((e) => creancesDouteuses(e, today).map((c) => ({ ...c, code: e.code }))),
    [entites, today],
  );
  const sansPayroll = useMemo(
    () => entites.filter((e) => e.store.payrollLines.length === 0).map((e) => e.code),
    [entites],
  );
  const [showDouteuses, setShowDouteuses] = useState(false);
  const stats = useMemo(() => {
    const e = entites.find((x) => x.code === reglagesCode) ?? entites[0];
    return e ? computeProjectionStats(e, today) : null;
  }, [entites, reglagesCode, today]);
  const clients = useMemo(() => {
    const e = entites.find((x) => x.code === reglagesCode) ?? entites[0];
    if (!e) return [];
    const map = new Map<string, number>();
    for (const inv of e.store.clientInvoices) {
      const n = (inv.client || "").trim();
      if (n) map.set(n, (map.get(n) ?? 0) + (inv.amountHt ?? 0));
    }
    return [...map.entries()].map(([name, ca]) => ({ name, ca })).sort((a, b) => b.ca - a.ca);
  }, [entites, reglagesCode]);

  const lastSync = entites
    .map((e) => e.store.lastSyncAt || e.store.bankRefreshedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const openInvoices = entites.reduce(
    (s, e) =>
      s +
      e.store.clientInvoices.filter(
        (i) => i.status !== "paye" && (i.remainingAmountTtc ?? i.amountTtc ?? 0) > 0,
      ).length,
    0,
  );
  const nbTx = entites.reduce((s, e) => s + (e.store.bankTransactions?.length ?? 0), 0);
  const famillesPresentes = useMemo(() => {
    const set = new Set(base?.flux.map((f) => f.categorie) ?? []);
    return FAMILLES.map((fam) => ({
      ...fam,
      categories: ALL_CATEGORIES.filter((c) => c.famille === fam.id && set.has(c.id)),
    })).filter((fam) => fam.categories.length > 0);
  }, [base]);

  const factorPlan = useMemo(
    () =>
      base && tl
        ? planFactorisation(base.flux, tl, model.seuil, model.plafond, reglagesByCode, today)
        : null,
    [base, tl, model.seuil, model.plafond, reglagesByCode, today],
  );
  const factorisables = useMemo(() => factorPlan?.selection.map((c) => c.flux) ?? [], [factorPlan]);
  const fiabilite = useMemo(
    () => (base ? controlesFiabilite(entites, base.flux, today) : null),
    [entites, base, today],
  );
  const caProjeteSnap =
    entites.find((e) => e.code === "MESELEC")?.store.projectedCaSnapshot ??
    entites[0]?.store.projectedCaSnapshot ??
    null;
  const caProjeteErp = useMemo(() => resumeCaProjete(caProjeteSnap), [caProjeteSnap]);
  const suggestionsAffaires = useMemo(() => {
    const code = entites.find((e) => e.code === "MESELEC")?.code ?? entites[0]?.code ?? "MESELEC";
    const reglages = getTresoEntite(code).reglages;
    return suggestionsPipelineAffaires({
      snapshot: caProjeteSnap,
      reglages,
      societeCode: code,
      classifyClient,
      delaiForType,
    });
  }, [caProjeteSnap, entites, tresoRev]);
  const suggestionsEnAttente = suggestionsAffaires.filter((s) => s.decision === "attente").length;
  // Paiement en plusieurs fois : parts enregistrées dans les réglages de la société.
  const repartitionDe = useCallback(
    (f: TresoFlux) => {
      const e = entites.find((x) => x.code === f.societeCode);
      if (!e || !base) return null;
      const repartitions = e.reglages.repartitions ?? {};
      const parts = repartitions[f.editId] ?? null;
      const total = parts
        ? base.flux
            .filter((x) => x.editId === f.editId && x.societeCode === f.societeCode)
            .reduce((t, x) => t + x.montant, 0)
        : f.montant;
      return {
        parts,
        total: Math.round(total * 100) / 100,
        today,
        onSave: (p: typeof parts) => {
          const next = { ...repartitions };
          if (p) next[f.editId] = p;
          else delete next[f.editId];
          saveReglages(f.societeCode, { repartitions: next });
          toast.success(p ? `Paiement réparti en ${p.length} fois` : "Paiement remis en une fois");
          setPanel(null);
          setPanelPeriode(null);
        },
      };
    },
    [entites, base, today],
  );

  // Compte de réserve (même nom pour toutes les sociétés qui en ont un).
  const reserve = useMemo(() => {
    const avec = entites.filter((e) => e.reglages.reserve?.nom);
    return avec.length
      ? { nom: avec[0]!.reglages.reserve!.nom, codes: avec.map((e) => e.code) }
      : null;
  }, [entites]);
  const detailReserveCalc = useMemo(() => {
    if (!entites.length) return null;
    const details = entites
      .map((e) => detailReserve(e, today))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    if (!details.length) return null;
    if (details.length === 1) return details[0]!;
    // Multi-sociétés : on agrège soldes / mouvements sous le même nom.
    const first = details[0]!;
    return {
      ...first,
      soldeSaisi: details.reduce((s, d) => s + d.soldeSaisi, 0),
      partis: details.reduce((s, d) => s + d.partis, 0),
      revenus: details.reduce((s, d) => s + d.revenus, 0),
      solde: details.reduce((s, d) => s + d.solde, 0),
      mouvements: details.flatMap((d) => d.mouvements).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }, [entites, today]);
  const ouvrirFiabilite = useCallback(() => {
    setPanelPeriode(null);
    setPanel({ kind: "fiabilite" });
  }, []);
  const panelOuvert = panel != null && panel.kind !== "nouveau";
  const panelResume = useMemo(
    () =>
      panelOuvert && panelPeriode && base && tl
        ? resumePeriode(base.flux, tl, panelPeriode.debut, panelPeriode.fin)
        : null,
    [panelOuvert, panelPeriode, base, tl],
  );
  const factorGains = useMemo(
    () => new Map(factorPlan?.selection.map((c) => [c.flux.id, c.avanceNette]) ?? []),
    [factorPlan],
  );

  const onToggleFactor = useCallback((f: TresoFlux, affacture: boolean) => {
    setAjustement(f.societeCode, f.editId, { affacture, date: undefined });
    toast.success(
      affacture
        ? `Factor activé · ${f.tiers || f.libelle}`
        : `Retour banque · ${f.tiers || f.libelle}`,
    );
  }, []);

  const nouveauFlux = useCallback(() => {
    setPanelPeriode(null);
    setPanel({
      kind: "nouveau",
      societeCode: codes[0] ?? "MESELEC",
      date: jour < today ? today : jour,
      sens: "sortie",
    });
  }, [codes, jour, today]);

  // N : nouveau flux. ← → : jour précédent ou suivant avec des flux dans l'Agenda.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || reglagesOpen || tensionsOuvertes) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      )
        return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        nouveauFlux();
        return;
      }
      if (vue !== "agenda" || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      const dates = joursAvecFlux(categorie);
      const cible =
        e.key === "ArrowRight" ? dates.find((d) => d > jour) : dates.filter((d) => d < jour).at(-1);
      if (!cible) return;
      e.preventDefault();
      ouvrirJour(cible);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    categorie,
    jour,
    joursAvecFlux,
    nouveauFlux,
    ouvrirJour,
    reglagesOpen,
    tensionsOuvertes,
    vue,
  ]);

  // Ouvrir : rouvre le dernier détail (sinon le prochain jour avec des flux).
  // Fermer : referme le détail ou les réglages ; les formulaires de saisie restent ouverts.
  const dernierDetail = useRef<{
    panel: PanelTarget;
    periode: { debut: string; fin: string } | null;
  } | null>(null);
  useEffect(() => {
    if (panel?.kind === "calcule") dernierDetail.current = { panel, periode: panelPeriode };
  }, [panel, panelPeriode]);
  const ouvrirDetail = () => {
    if (panel || reglagesOpen || !base) return;
    const dernier = dernierDetail.current;
    if (dernier) {
      setPanelPeriode(dernier.periode);
      setPanel(dernier.panel);
      return;
    }
    const prochain = base.flux
      .filter((f) => f.date >= today && f.source !== "banque")
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (prochain) openFlux(base.flux.filter((f) => f.date === prochain.date));
  };
  const fermerDetail = () => {
    if (reglagesOpen) setReglagesOpen(false);
    else if (panel?.kind === "calcule") fermerPanneauFlux();
  };
  useSwipeDeuxDoigts({ actif: !isMobile, onGauche: ouvrirDetail, onDroite: fermerDetail });

  const basculeDetail = useRef({ ouvrirDetail, fermerDetail, ouvert: false });
  basculeDetail.current = {
    ouvrirDetail,
    fermerDetail,
    ouvert: panel?.kind === "calcule" || reglagesOpen,
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.code !== "KeyD") return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      const b = basculeDetail.current;
      if (b.ouvert) b.fermerDetail();
      else b.ouvrirDetail();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Porté dans l'en-tête app : solde + recherche élargie + icônes.
  const dansEntete = Boolean(enteteSlot);

  if (!tl || !base || !firstReglages) {
    return <p className="text-sm text-muted-foreground">Sélectionnez au moins une entité.</p>;
  }

  const seuil = model.seuil;
  const zoom: ZoomPreset = presetForPx(px);

  const fluxFiltres = categorie ? base.flux.filter((f) => f.categorie === categorie) : base.flux;
  const joursTension = (debut: string, fin: string, creux: string) =>
    joursAvecFlux(null)
      .filter((d) => d >= debut && d < fin)
      .concat(creux)
      .filter((d, i, all) => all.indexOf(d) === i)
      .sort()
      .slice(0, 12)
      .map((date) => ({ date, solde: tl.days[tl.indexByDate.get(date) ?? 0]?.solde ?? 0 }));

  const barre = (
    <div
      className={cn(
        "relative min-w-0 overflow-visible",
        dansEntete ? "flex items-center gap-2" : "flex flex-col gap-2",
      )}
    >
      <div className={cn("flex items-center gap-1.5", dansEntete ? "shrink-0" : "min-w-0")}>
        <PilotageDuJour
          compact={dansEntete || isMobile}
          solde={model.ouverture}
          banque={model.ouverture - model.reserve}
          pointBas={tl.pointBas}
          reserve={reserve ? { nom: reserve.nom, montant: model.reserve } : null}
          detailReserve={detailReserveCalc}
        />
        {fiabilite ? (
          <VoyantFiabilite
            compact={dansEntete || isMobile}
            rapport={fiabilite}
            onOpen={ouvrirFiabilite}
          />
        ) : null}
        {!dansEntete ? (
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1 px-2 text-warning"
              onClick={() => setTensionsOuvertes(true)}
              aria-label={`Points de tension : ${tl.tensions.length}`}
              title="Points de tension"
            >
              <AlertTriangle className="h-4 w-4" />
              <span className="font-semibold tabular-nums">{tl.tensions.length}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 w-9 p-0"
              onClick={nouveauFlux}
              aria-label="Nouveau flux"
              title="Nouveau flux (N)"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </div>

      <div
        className={cn(
          "min-w-0",
          // En-tête : la recherche cède la place au solde / aux outils (pas l'inverse).
          dansEntete ? "min-w-[10rem] flex-1" : "w-full",
        )}
      >
        <RechercheTreso
          ref={rechercheRef}
          compact={dansEntete}
          entites={entites}
          flux={base.flux}
          today={today}
          start={ctx.start}
          end={ctx.end}
          multiSociete={codes.length > 1}
          raccourciActif={!reglagesOpen && !tensionsOuvertes}
          onOpenFlux={openFlux}
          onOpenCaProjete={openCaProjete}
          onFocusDate={(d) => {
            setJour(d);
            if (vue !== "frise") return;
            setRecenterDate(d);
            setRecenterKey((k) => k + 1);
          }}
        />
      </div>

      <div
        className={cn(
          "flex shrink-0 items-center gap-0.5",
          !dansEntete && "scrollbar-none -mx-1 overflow-x-auto px-1 pb-0.5",
        )}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onImport(f);
            e.target.value = "";
          }}
        />
        <div className={cn("flex shrink-0 rounded-lg bg-muted p-0.5", isMobile && "hidden")}>
          <button
            type="button"
            onClick={() => setVue("agenda")}
            className={cn(
              "rounded-md px-1.5 py-1",
              vue === "agenda" ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
            aria-label="Vue agenda"
            title="Agenda"
          >
            <CalendarDays className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setVue("frise")}
            className={cn(
              "rounded-md px-1.5 py-1",
              vue === "frise" ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
            aria-label="Vue frise"
            title="Frise"
          >
            <Waves className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVue("grille");
              // La grille a besoin de toute la largeur : pas de panneau ouvert par défaut.
              setPanel(null);
              setPanelPeriode(null);
              setGrilleAddCtx(null);
              setRetour([]);
            }}
            className={cn(
              "rounded-md px-1.5 py-1",
              !dansEntete && "hidden sm:inline-flex",
              vue === "grille" ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
            aria-label="Vue grille mensuelle"
            title="Grille mensuelle"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVue("tableau");
              setPanel(null);
              setPanelPeriode(null);
              setGrilleAddCtx(null);
              setRetour([]);
            }}
            className={cn(
              "rounded-md px-1.5 py-1",
              !dansEntete && "hidden sm:inline-flex",
              vue === "tableau" ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
            aria-label="Vue tableau"
            title="Liste des flux"
          >
            <LayoutList className="h-4 w-4" />
          </button>
        </div>
        {dansEntete ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1 px-2 text-warning"
              onClick={() => setTensionsOuvertes(true)}
              aria-label={`Points de tension : ${tl.tensions.length}`}
              title="Points de tension"
            >
              <AlertTriangle className="h-4 w-4" />
              <span className="font-semibold tabular-nums">{tl.tensions.length}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 w-9 p-0"
              onClick={nouveauFlux}
              aria-label="Nouveau flux"
              title="Nouveau flux (N)"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-9 gap-1 px-2", !dansEntete && "hidden sm:inline-flex")}
          onClick={() => setSuggestionsOpen(true)}
          aria-label={
            suggestionsEnAttente
              ? `Affaires à terminer : ${suggestionsEnAttente} suggestions`
              : "Affaires à terminer"
          }
          title="Affaires commencées — reliquat à facturer le mois suivant"
        >
          <HardHat className="h-4 w-4" />
          {suggestionsEnAttente ? (
            <span className="font-semibold tabular-nums">{suggestionsEnAttente}</span>
          ) : null}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-9 w-9 p-0", !dansEntete && "hidden sm:inline-flex")}
          onClick={() => setStatsOpen(true)}
          aria-label="Stats période"
          title="Totaux encaissements / décaissements sur une période"
        >
          <Calculator className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-9 w-9 p-0", !dansEntete && "hidden sm:inline-flex")}
          onClick={() => setReglagesOpen(true)}
          aria-label="Réglages trésorerie"
          title="Réglages (compte de réserve, factor…)"
        >
          <Settings2 className="h-4 w-4" />
        </Button>
        <MenuOutilsTreso entites={entites}>
          {!dansEntete ? (
            <>
              <DropdownMenuItem
                onClick={() => {
                  setVue("grille");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
                className="sm:hidden"
              >
                <LayoutGrid className="mr-2 h-3.5 w-3.5" />
                Grille mensuelle
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setVue("tableau");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
                className="sm:hidden"
              >
                <LayoutList className="mr-2 h-3.5 w-3.5" />
                Liste des flux
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSuggestionsOpen(true)} className="sm:hidden">
                <HardHat className="mr-2 h-3.5 w-3.5" />
                Affaires à terminer
                {suggestionsEnAttente ? ` (${suggestionsEnAttente})` : ""}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStatsOpen(true)} className="sm:hidden">
                <Calculator className="mr-2 h-3.5 w-3.5" />
                Stats période
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuItem onClick={() => setReglagesOpen(true)}>Réglages</DropdownMenuItem>
          <DropdownMenuItem onClick={() => fileRef.current?.click()}>
            <Upload className="mr-2 h-3.5 w-3.5" />
            Importer CSV
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => exportFluxCsv(base.flux, "base")}>
            Exporter CSV
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => exportFluxExcel(base.flux, tl.days, "base")}>
            Exporter Excel
          </DropdownMenuItem>
        </MenuOutilsTreso>
      </div>
    </div>
  );

  return (
    <div className="treso-page flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="min-w-0 flex-1 space-y-2.5 overflow-y-auto overflow-x-hidden px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        {isMobile ? (
          <TresoMobileBar
            solde={model.ouverture}
            banque={model.ouverture - model.reserve}
            pointBas={tl.pointBas}
            tensions={tl.tensions.length}
            onStats={() => setStatsOpen(true)}
            onNouveau={nouveauFlux}
            onTensions={() => setTensionsOuvertes(true)}
          />
        ) : null}
        {enteteSlot ? (
          createPortal(barre, enteteSlot)
        ) : isMobile ? (
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <RechercheTreso
                ref={rechercheRef}
                compact
                entites={entites}
                flux={base.flux}
                today={today}
                start={ctx.start}
                end={ctx.end}
                multiSociete={codes.length > 1}
                raccourciActif={!reglagesOpen && !tensionsOuvertes}
                onOpenFlux={openFlux}
                onOpenCaProjete={openCaProjete}
                onFocusDate={(d) => setJour(d)}
              />
            </div>
            <MenuOutilsTreso entites={entites} triggerClassName="h-11 w-11 shrink-0">
              <DropdownMenuItem
                onClick={() => {
                  setVue("agenda");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
              >
                <CalendarDays className="mr-2 h-3.5 w-3.5" />
                Agenda
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setVue("frise");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
              >
                <Waves className="mr-2 h-3.5 w-3.5" />
                Frise
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setVue("grille");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
              >
                <LayoutGrid className="mr-2 h-3.5 w-3.5" />
                Grille mensuelle
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setVue("tableau");
                  setPanel(null);
                  setPanelPeriode(null);
                  setGrilleAddCtx(null);
                  setRetour([]);
                }}
              >
                <LayoutList className="mr-2 h-3.5 w-3.5" />
                Liste des flux
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSuggestionsOpen(true)}>
                <HardHat className="mr-2 h-3.5 w-3.5" />
                Affaires à terminer
                {suggestionsEnAttente ? ` (${suggestionsEnAttente})` : ""}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStatsOpen(true)}>
                <Calculator className="mr-2 h-3.5 w-3.5" />
                Stats période
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setReglagesOpen(true)}>
                <Settings2 className="mr-2 h-3.5 w-3.5" />
                Réglages
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-3.5 w-3.5" />
                Importer CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportFluxCsv(base.flux, "base")}>
                Exporter CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportFluxExcel(base.flux, tl.days, "base")}>
                Exporter Excel
              </DropdownMenuItem>
            </MenuOutilsTreso>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImport(f);
                e.target.value = "";
              }}
            />
          </div>
        ) : (
          barre
        )}

        {isMobile ? (
          <ProchainsFlux
            flux={fluxFiltres}
            timeline={tl}
            today={today}
            seuil={seuil}
            onSelect={(f) => openFlux([f])}
            mobile
            defaultHorizon={3}
            defaultLimit={8}
            maxHeightClass="max-h-[40vh]"
            title="72 prochaines heures"
          />
        ) : null}

        {vue === "frise" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 text-xs">
              {(["pessimiste", "optimiste"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setGhostOn((g) => ({ ...g, [k]: !g[k] }))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors",
                    ghostOn[k]
                      ? "border-foreground/25 bg-card"
                      : "border-transparent text-muted-foreground",
                  )}
                >
                  <span
                    className="h-0 w-3 border-t-2 border-dotted"
                    style={{ borderColor: GHOST_COLORS[k] }}
                  />
                  {k === "pessimiste" ? "Pess." : "Opt."}
                </button>
              ))}
            </div>
            <div className="hidden rounded-lg bg-muted p-0.5 sm:flex">
              {(["semaine", "mois", "trimestre"] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => {
                    setPx(ZOOM_PX[z]);
                    setRecenterDate(undefined);
                    setRecenterKey((k) => k + 1);
                  }}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs font-medium capitalize",
                    zoom === z ? "bg-card shadow-sm" : "text-muted-foreground",
                  )}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {vue === "agenda" ? (
          <AgendaTreso
            flux={fluxFiltres}
            fluxTous={base.flux}
            timeline={tl}
            today={today}
            start={ctx.start}
            end={ctx.end}
            selected={jour}
            categorie={categorie}
            onCategorie={choisirCategorie}
            onSelectJour={(d) => ouvrirJour(d)}
          />
        ) : vue === "frise" ? (
          <>
            <Flottaison
              timeline={tl}
              flux={base.flux}
              ghosts={ghosts}
              seuil={seuil}
              plafond={model.plafond}
              start={ctx.start}
              end={ctx.end}
              today={today}
              px={px}
              onPxChange={setPx}
              onMoveFlux={onMoveFlux}
              onSelectFlux={openFlux}
              draggingIds={dragging && preview ? preview.ids : EMPTY}
              onDragStateChange={setDragging}
              compact={isMobile}
              recenterKey={recenterKey}
              recenterDate={recenterDate}
            />
            <div className="space-y-1 text-[11px] text-muted-foreground">
              {(["entree", "sortie"] as const).map((sens) => {
                const fams = famillesPresentes.filter((f) => f.sens === sens);
                if (!fams.length) return null;
                return (
                  <div key={sens} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="w-[5.5rem] shrink-0 font-semibold uppercase tracking-wide">
                      {sens === "entree" ? "↑ Entrées" : "↓ Sorties"}
                    </span>
                    {fams.map((fam) => (
                      <span key={fam.id} className="inline-flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{fam.label}</span>
                        {fam.categories.length > 1 ? (
                          fam.categories.map((c) => (
                            <span key={c.id} className="inline-flex items-center gap-1">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ background: c.color }}
                              />
                              {c.label}
                            </span>
                          ))
                        ) : (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: fam.categories[0]!.color }}
                          />
                        )}
                      </span>
                    ))}
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-foreground/70" /> certain
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-foreground/45" /> probable
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border border-dashed border-foreground/70" />{" "}
                  hypothèse
                </span>
                <span className="ml-auto hidden sm:inline">
                  Clic pastille = détail · glisser = décaler · pincer ou ⌘ + molette = zoom · ⇧D ou
                  2 doigts ← / → hors frise = ouvrir / fermer le détail
                </span>
              </div>
            </div>
          </>
        ) : vue === "grille" ? (
          <GrilleMensuelle
            flux={base.flux}
            timeline={tl}
            today={today}
            seuil={seuil}
            plafond={model.plafond}
            onSelectFlux={openGrilleCell}
          />
        ) : (
          <FluxTable
            flux={base.flux}
            today={today}
            societes={codes}
            defaultSociete={codes[0] ?? "MESELEC"}
            onOpen={(f) => openFlux([f])}
            onQuickAdd={(m) => {
              saveManuel(m);
              toast.success(`Flux ajouté : ${m.libelle}`);
            }}
          />
        )}

        {sansPayroll.length && !isMobile ? (
          <div className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs">
            <span className="font-semibold">Aucun prévisionnel social saisi</span>{" "}
            <span className="text-muted-foreground">
              pour {sansPayroll.join(", ")} : les salaires et charges sociales n'apparaissent pas
              dans la frise tant qu'aucune ligne de paie n'est renseignée.
            </span>{" "}
            <a href="/finance/postes/social" className="font-medium text-primary hover:underline">
              Ajouter le prévisionnel →
            </a>
          </div>
        ) : null}

        {douteuses.length ? (
          <div
            className={cn(
              "rounded-lg border border-border/70 bg-card px-3 py-2 text-xs",
              isMobile && "order-last",
            )}
          >
            <button
              type="button"
              className="flex w-full items-center gap-2 text-left"
              onClick={() => setShowDouteuses((v) => !v)}
            >
              <span className="font-semibold">
                {douteuses.length} facture{douteuses.length > 1 ? "s" : ""} écartée
                {douteuses.length > 1 ? "s" : ""} du prévisionnel
              </span>
              <span className="tabular-nums text-muted-foreground">
                {euroK(douteuses.reduce((s, c) => s + c.montant, 0))}
                {!isMobile ? (
                  <>
                    {" "}
                    · échues depuis plus de {firstReglages.creanceExclusionJours} j (litige ou
                    paiement non lettré dans Pennylane ?)
                  </>
                ) : null}
              </span>
              <span className="ml-auto text-primary">{showDouteuses ? "Masquer" : "Voir"}</span>
            </button>
            {showDouteuses ? (
              <ul className="mt-2 divide-y divide-border/50">
                {douteuses.map((c, i) => (
                  <li key={i} className="flex items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 truncate">
                      {c.client}
                      {c.numero ? ` · ${c.numero}` : ""}
                    </span>
                    <span className="text-muted-foreground">
                      échue le {fmtJourCourt(c.echeance)} · {c.joursRetard} j
                    </span>
                    <span className="w-20 text-right font-semibold tabular-nums">
                      {euroK(c.montant)}
                    </span>
                  </li>
                ))}
                <li className="pt-1.5 text-muted-foreground">
                  Pour les réintégrer : Réglages → « Écarter les factures en retard de plus de » (0
                  = tout garder).
                </li>
              </ul>
            ) : null}
          </div>
        ) : null}

        {caProjeteErp && !isMobile ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-card px-3 py-2 text-xs">
            <span className="font-semibold">CA projeté ERP</span>
            <span className="tabular-nums text-muted-foreground">{caProjeteErp.monthKey}</span>
            <span className="font-semibold tabular-nums">
              {euroK(caProjeteErp.caProjeteMoisHt)} HT
            </span>
            <span className="text-muted-foreground">
              · {caProjeteErp.nbProjets} chantier{caProjeteErp.nbProjets > 1 ? "s" : ""}
              {stats?.caMensuelSource === "erp" ? " · alimente la projection" : ""}
            </span>
            <a
              href="/finance/chantiers"
              className="ml-auto font-medium text-primary hover:underline"
            >
              Détail chantiers →
            </a>
          </div>
        ) : null}

        {/* Échéancier desktop : sur mobile il est déjà au-dessus de l'agenda. */}
        <div className={cn("space-y-3", isMobile && "hidden")}>
          {vue !== "tableau" ? (
            <ProchainsFlux
              flux={fluxFiltres}
              timeline={tl}
              today={today}
              seuil={seuil}
              onSelect={(f) => openFlux([f])}
              defaultLimit={10}
              maxHeightClass="max-h-[22rem]"
            />
          ) : null}
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
            {cloud.state === "local" ? (
              <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            ) : (
              <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {cloud.state === "local"
                ? cloud.message
                : cloud.state === "loading"
                  ? "Chargement Supabase…"
                  : "Saisies et réglages enregistrés dans Supabase."}{" "}
              · {openInvoices} factures ouvertes · {nbTx} mvts banque
              {!lastSync ? (
                <>
                  {" · "}
                  <Link to="/finance/reglages" className="underline">
                    Synchroniser Pennylane
                  </Link>
                </>
              ) : null}
            </span>
          </p>
        </div>
      </div>

      <Dialog open={tensionsOuvertes} onOpenChange={setTensionsOuvertes}>
        <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-5xl gap-3 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Points de tension</DialogTitle>
            <DialogDescription>
              {tl.tensions.length} sur 12 mois
              {factorisables.length
                ? ` · ${factorisables.length} facture${factorisables.length > 1 ? "s" : ""} à factoriser pour le premier creux`
                : ""}
              . Cliquez une date pour afficher son détail.
            </DialogDescription>
          </DialogHeader>
          {tl.tensions.length ? (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {tl.tensions.map((t) => {
                const pourFactor = t.id === factorPlan?.tension.id;
                return (
                  <TensionCard
                    key={t.id}
                    tension={t}
                    onSelectFlux={(list) => {
                      setTensionsOuvertes(false);
                      openFlux(list);
                    }}
                    jours={joursTension(t.debut, t.fin, t.dateCreux)}
                    onSelectJour={(date) => {
                      setTensionsOuvertes(false);
                      setVue("agenda");
                      ouvrirJour(date);
                    }}
                    factorisables={pourFactor ? factorisables : undefined}
                    factorGains={pourFactor ? factorGains : undefined}
                    onToggleFactor={pourFactor ? onToggleFactor : undefined}
                    className="shadow-none"
                  />
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
              Le solde reste au-dessus du seuil de confort sur tout l'horizon.
            </p>
          )}
        </DialogContent>
      </Dialog>

      <FluxPanel
        target={panel}
        reinjection={reserve}
        repartitionDe={repartitionDe}
        fiabilite={
          fiabilite ? (
            <PanneauFiabilite
              rapport={fiabilite}
              multiSocietes={codes.length > 1}
              onAjouter={(list) => {
                saveManuels(list.map((m) => ({ ...m, id: uid() })));
                toast.success(
                  list.length > 1
                    ? `${list.length} dépenses ajoutées chaque mois`
                    : `${list[0]?.libelle} ajouté chaque mois`,
                );
              }}
              onOuvrirReglages={(code) => {
                setReglagesCode(code);
                setReglagesFocus("echeanciers");
                setReglagesOpen(true);
              }}
            />
          ) : null
        }
        societes={allCodes}
        side={
          !dansEntete || isMobile
            ? "bottom"
            : vue === "tableau" || vue === "grille" || !assezLargePourDock
              ? "overlay"
              : "dock"
        }
        onClose={fermerPanneauFlux}
        // Grille F : liste (+ Ajouter) à l'ouverture ; détail dès qu'on clique une ligne (retour > 0).
        preferListe={Boolean(grilleAddCtx) && retour.length === 0}
        onSaveManuel={(m) => {
          saveManuel({
            ...m,
            // Depuis la grille F : rester en « prévu » même si échéance passée.
            statut: grilleAddCtx ? (m.statut === "realise" ? m.statut : "probable") : m.statut,
          });
          toast.success("Flux enregistré");
        }}
        onNouveauDepuisListe={
          grilleAddCtx
            ? () => {
                if (panel && panel.kind !== "nouveau") setRetour((r) => [...r, panel]);
                setPanel({
                  kind: "nouveau",
                  societeCode: codes[0] ?? "MESELEC",
                  date: grilleAddCtx.date,
                  dateEmission: grilleAddCtx.dateEmission,
                  sens: grilleAddCtx.sens,
                  categorie: grilleAddCtx.categorie,
                  libelle: grilleAddCtx.libelle,
                  ...(grilleAddCtx.compte ? { compte: grilleAddCtx.compte } : {}),
                  tauxTva: grilleAddCtx.tauxTva,
                  ...(grilleAddCtx.affacture != null ? { affacture: grilleAddCtx.affacture } : {}),
                  statut: "probable",
                });
              }
            : undefined
        }
        onDeleteManuel={(m) => deleteManuel(m.societeCode, m.id)}
        onAjuster={(code, refId, patchDemande) => {
          // Date antidatée : le flux est considéré comme déjà passé en banque (réalisé).
          // Revenir à une date future ou à la date calculée lève ce statut.
          let patch = patchDemande;
          if (patch && "date" in patch) {
            const actuel = getTresoEntite(code).ajustements[refId]?.statut;
            if (patch.date && patch.date < today) patch = { ...patch, statut: "realise" };
            else if (actuel === "realise") patch = { ...patch, statut: undefined };
          }
          if (patch?.date) {
            const fromPanel =
              panel?.kind === "calcule"
                ? panel.flux.find((f) => f.id === refId || f.editId === refId)
                : undefined;
            const f = fromPanel ?? model.baseFlux.find((x) => x.id === refId || x.editId === refId);
            if (f) {
              const m = findManuel(f);
              if (m && m.recurrence === "ponctuel") {
                saveManuel({
                  ...m,
                  date: patch.date,
                  statut:
                    patch.date < today ? "realise" : m.statut === "realise" ? "certain" : m.statut,
                });
                return;
              }
            }
          }
          setAjustement(code, refId, patch);
        }}
        onOpenFlux={ouvrirDepuisPanneau}
        onRetour={retour.length ? revenir : undefined}
        onRetourListe={(editId) => {
          if (!panelPeriode) {
            fermerPanneauFlux();
            return;
          }
          showFlux(
            base.flux.filter(
              (f) =>
                f.editId !== editId &&
                f.date >= panelPeriode.debut &&
                f.date <= panelPeriode.fin &&
                (!categorie || f.categorie === categorie),
            ),
          );
        }}
        resume={panelResume}
        seuil={seuil}
        enveloppes={Object.assign({}, ...entites.map((e) => e.reglages.enveloppes ?? {}))}
        onSetEnveloppe={setManuelEnveloppe}
        onSetHorsEnveloppe={setHorsEnveloppe}
        onPatchCaProjete={patchCaProjete}
      />
      <StatsPeriodePanel
        open={statsOpen}
        onClose={() => setStatsOpen(false)}
        flux={base.flux}
        timeline={tl}
        today={today}
        horizonEnd={ctx.end}
        categorie={categorie}
        side={!dansEntete || isMobile ? "bottom" : "right"}
        onOpenFlux={(list) => {
          setStatsOpen(false);
          openFlux(list);
          revenirAuxStats.current = true;
        }}
      />
      <SuggestionsAffairesPanel
        open={suggestionsOpen}
        onClose={() => setSuggestionsOpen(false)}
        societeCode={
          entites.find((e) => e.code === "MESELEC")?.code ?? entites[0]?.code ?? "MESELEC"
        }
        snapshot={caProjeteSnap}
        reglages={
          getTresoEntite(
            entites.find((e) => e.code === "MESELEC")?.code ?? entites[0]?.code ?? "MESELEC",
          ).reglages
        }
        classifyClient={classifyClient}
        delaiForType={delaiForType}
        onPatch={patchCaProjete}
        side={!dansEntete || isMobile ? "bottom" : "right"}
      />
      <ReglagesPanel
        open={reglagesOpen}
        onClose={() => {
          setReglagesOpen(false);
          setReglagesFocus(null);
        }}
        focus={reglagesFocus}
        codes={codes}
        code={codes.includes(reglagesCode) ? reglagesCode : (codes[0] ?? "MESELEC")}
        onCodeChange={setReglagesCode}
        reglages={(entites.find((e) => e.code === reglagesCode) ?? entites[0])!.reglages}
        onChange={(patch) =>
          saveReglages(codes.includes(reglagesCode) ? reglagesCode : codes[0]!, patch)
        }
        stats={stats}
        clients={clients}
        side={!dansEntete || isMobile ? "bottom" : "right"}
        today={today}
        detteDeclaree={
          (entites.find((e) => e.code === reglagesCode) ?? entites[0])?.store.socialDebt ?? []
        }
      />
    </div>
  );
}

const EMPTY = new Set<string>();
