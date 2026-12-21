import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/commerce/AppShell";
import { AoSuiviTable } from "@/components/commerce/AoSuiviTable";
import { AoCreateWizard } from "@/components/commerce/AoCreateWizard";
import { AoDetailSheet } from "@/components/commerce/AoDetailSheet";
import { AoMobileCard } from "@/components/commerce/AoMobileCard";
import { CommerceAoDateFilters } from "@/components/commerce/CommerceAoDateFilters";
import { CommerceAoKanban } from "@/components/commerce/CommerceAoKanban";
import { CommerceAoSecteurFilter } from "@/components/commerce/CommerceAoSecteurFilter";
import { CommerceKpiBar, type CommerceKpiKey } from "@/components/commerce/CommerceKpiBar";
import { CommerceSecteurKpiBar } from "@/components/commerce/CommerceSecteurKpiBar";
import { CommerceStatusTabs, type AoStatutTab } from "@/components/commerce/CommerceStatusTabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Card, CardContent } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  useAppelsOffres,
  useAoDocumentCounts,
  useCommerceSettings,
  useSocietes,
  useUpsertAppelOffre,
} from "@/hooks/useCommerceData";
import { matchesAoSocieteFilter, useAoSocieteFilter } from "@/hooks/useAoSocieteFilter";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import {
  AO_STATUT_LABELS,
  AO_STATUTS,
  type AoSecteurCode,
  type AoStatut,
} from "@/lib/commerceTypes";
import { AO_STATUT_STYLES } from "@/lib/aoStatusStyles";
import {
  matchesAoDateFilter,
  matchesAoSecteurFilter,
  type AoDateFilterPreset,
} from "@/lib/aoFilters";
import { formatEuro } from "@/lib/bpuEngine";
import { chiffreurAAttribuer, exportAoSuiviXlsx } from "@/lib/aoSuivi";
import { daysUntil } from "@/lib/bpuEngine";
import {
  applyAoSuiviView,
  aoOrdreParDefaut,
  type AoSuiviColumnFilters,
  type AoSuiviSort,
} from "@/lib/aoSuiviFilters";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import type { AppelOffre } from "@/lib/commerceTypes";
import {
  Briefcase,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  LayoutList,
  Radar,
  Search,
  SlidersHorizontal,
} from "lucide-react";

type AoViewMode = "liste" | "kanban";

type MobileQuickFilter = "semaine" | "attribuer" | "visite" | "certif";

const TERMINES = ["depose", "gagne", "perdu", "abandonne"];

/** Filtres rapides du téléphone : les questions qu'on se pose sur le terrain. */
const MOBILE_QUICK: Record<
  MobileQuickFilter,
  { label: string; on: string; test: (ao: AppelOffre) => boolean }
> = {
  semaine: {
    label: "À rendre sous 7 j",
    on: "border-orange-500/40 bg-orange-500/15 text-orange-700 dark:text-orange-300",
    test: (ao) => {
      const d = daysUntil(ao.date_limite_depot);
      return d != null && d >= 0 && d <= 7 && !TERMINES.includes(ao.statut);
    },
  },
  attribuer: {
    label: "Chiffreur à attribuer",
    on: "border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300",
    test: (ao) => chiffreurAAttribuer(ao),
  },
  visite: {
    label: "Visite obligatoire",
    on: "border-orange-500/40 bg-orange-500/15 text-orange-700 dark:text-orange-300",
    test: (ao) => ao.visite_statut === "obligatoire",
  },
  certif: {
    label: "Certif manquante",
    on: "border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300",
    test: (ao) => Boolean(ao.certifs_alerte),
  },
};

/** État de vue conservé pendant la session (retour depuis le détail d'un AO). */
function useSessionState<T>(key: string, initial: T) {
  const storageKey = `ao-list:${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* stockage indisponible */
    }
  }, [storageKey, value]);
  return [value, setValue] as const;
}

/** Préférence d'affichage conservée d'une visite à l'autre. */
function useLocalState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw) as T);
    } catch {
      /* stockage indisponible */
    }
  }, [key]);
  const update = (next: T) => {
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  };
  return [value, update] as const;
}

const MOBILE_GROUP_ORDER: AoStatut[] = [
  "en_cours",
  "analyse",
  "non_traite",
  "depose",
  "gagne",
  "perdu",
  "abandonne",
  "supprime",
];

export const Route = createFileRoute("/commerce/appels-offres/")({
  component: AppelsOffresPage,
});

function AppelsOffresPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { hasEditorAccess } = useCommerceAuth();
  const canEdit = hasEditorAccess("appels_offres");
  const { data: aos = [], isLoading } = useAppelsOffres();
  const { data: docCounts = {} } = useAoDocumentCounts();
  const { data: societes = [] } = useSocietes();
  const { selectedSocieteId } = useAoSocieteFilter();
  const { data: settings } = useCommerceSettings();
  const upsert = useUpsertAppelOffre();
  const [filter, setFilter] = useSessionState("filter", "");
  const [statutTab, setStatutTab] = useSessionState<AoStatutTab>("statutTab", "all");
  const [kpiFilter, setKpiFilter] = useSessionState<CommerceKpiKey | null>("kpiFilter", null);
  const [viewMode, setViewMode] = useSessionState<AoViewMode>("viewMode", "liste");
  const [dateMax, setDateMax] = useSessionState("dateMax", "");
  const [datePreset, setDatePreset] = useSessionState<AoDateFilterPreset | null>(
    "datePreset",
    null,
  );
  const [secteurFilter, setSecteurFilter] = useSessionState<AoSecteurCode[]>("secteurFilter", []);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [detailAoId, setDetailAoId] = useState<string | null>(null);
  // Indicateurs repliés à la demande (et non plus au défilement), choix mémorisé.
  const [kpisCollapsed, setKpisCollapsed] = useLocalState("ao-list:kpis-replies", true);
  const [exporting, setExporting] = useState(false);
  // Filtres et tri par colonne du tableau (flèches d'en-tête façon Excel).
  const [colFilters, setColFilters] = useSessionState<AoSuiviColumnFilters>("colFilters", {});
  const [colSort, setColSort] = useSessionState<AoSuiviSort>("colSort", null);
  // Filtres rapides du téléphone (cumulables).
  const [quick, setQuick] = useSessionState<MobileQuickFilter[]>("quick", []);

  function openAoDetail(ao: AppelOffre) {
    if (isMobile) {
      setDetailAoId(ao.id);
    } else {
      void navigate({ to: "/commerce/appels-offres/$aoId", params: { aoId: ao.id } });
    }
  }

  const activeFilterCount =
    (datePreset || dateMax ? 1 : 0) +
    (secteurFilter.length > 0 ? 1 : 0) +
    (viewMode === "kanban" ? 1 : 0);

  const defaultSocieteId =
    selectedSocieteId !== "all" ? selectedSocieteId : (societes[0]?.id ?? "");

  const scopedAos = useMemo(
    () => aos.filter((ao) => matchesAoSocieteFilter(ao.societe_attribuee_id, selectedSocieteId)),
    [aos, selectedSocieteId],
  );

  const actifs = scopedAos.filter((a) => !["gagne", "perdu", "abandonne"].includes(a.statut));
  const montantPipeline = actifs.reduce((s, a) => s + (a.montant_estime ?? 0), 0);
  const gagnes = scopedAos.filter((a) => a.statut === "gagne");
  const montantGagne = gagnes.reduce((s, a) => s + (a.montant_estime ?? 0), 0);

  // Recherche, échéance, secteur et KPI : tout sauf l'onglet de statut, pour que les
  // compteurs des onglets suivent la recherche.
  const searched = scopedAos.filter((ao) => {
    const q = filter.trim().toLowerCase();
    const donneur = ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "";
    const matchSearch =
      !q ||
      [
        ao.reference,
        ao.titre,
        donneur,
        ao.lieu,
        ao.chiffreur,
        ao.lots_pour_nous,
        ao.certifs_exigees,
        ao.visite_note,
      ].some((v) => v?.toLowerCase().includes(q));
    const matchKpi =
      !kpiFilter ||
      (kpiFilter === "pipeline" && !["gagne", "perdu", "abandonne"].includes(ao.statut)) ||
      (kpiFilter === "montant" && !["gagne", "perdu", "abandonne"].includes(ao.statut)) ||
      (kpiFilter === "gagnes" && ao.statut === "gagne");
    const matchDate = matchesAoDateFilter(ao.date_limite_depot, dateMax, datePreset);
    const secteurCodes = (ao.ao_secteurs ?? []).map((s) => s.secteur);
    const matchSecteur = matchesAoSecteurFilter(secteurCodes, secteurFilter);
    return matchSearch && matchKpi && matchDate && matchSecteur;
  });

  const statusCounts: Record<AoStatutTab, number> = {
    all: searched.length,
    non_traite: 0,
    analyse: 0,
    en_cours: 0,
    depose: 0,
    gagne: 0,
    perdu: 0,
    abandonne: 0,
    supprime: 0,
  };
  for (const ao of searched) statusCounts[ao.statut as AoStatut]++;

  const filtered = aoOrdreParDefaut(
    searched.filter((ao) => statutTab === "all" || ao.statut === statutTab),
  );

  const tableRows = useMemo(
    () => applyAoSuiviView(filtered, colFilters, colSort),
    [filtered, colFilters, colSort],
  );
  const colFilterCount = Object.keys(colFilters).length + (colSort ? 1 : 0);

  const mobileRows = filtered.filter((ao) => quick.every((q) => MOBILE_QUICK[q].test(ao)));
  // Téléphone : le travail en cours d'abord, les dossiers clos à la fin.
  const mobileGroups = MOBILE_GROUP_ORDER.filter((st) => AO_STATUTS.includes(st))
    .map((statut) => ({
      statut,
      items: mobileRows.filter((ao) => ao.statut === statut),
    }))
    .filter((g) => g.items.length > 0);

  const syncLabel = settings?.last_erp_sync_at
    ? new Date(settings.last_erp_sync_at).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  async function moveAoStatut(aoId: string, statut: AoStatut) {
    if (!canEdit) return;
    await upsert.mutateAsync({ id: aoId, statut });
  }

  const viewToggle = (
    <ToggleGroup
      type="single"
      value={viewMode}
      onValueChange={(v) => v && setViewMode(v as AoViewMode)}
      className="shrink-0 rounded-lg border border-border/70 bg-card p-0.5"
    >
      <ToggleGroupItem
        value="liste"
        aria-label="Vue liste"
        className="h-8 gap-1.5 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
      >
        <LayoutList className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Liste</span>
      </ToggleGroupItem>
      <ToggleGroupItem
        value="kanban"
        aria-label="Vue kanban"
        className="h-8 gap-1.5 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
      >
        <Columns3 className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Kanban</span>
      </ToggleGroupItem>
    </ToggleGroup>
  );

  return (
    <>
      <AppShell
        title="Appels d'offres"
        titleIcon={Briefcase}
        flush
        syncLabel={syncLabel}
        primaryAction={
          canEdit ? { label: "Créer un AO", onClick: () => setWizardOpen(true) } : undefined
        }
        inlineAction={
          <Button variant="outline" size="sm" className="h-9 gap-2 px-3 sm:h-8" asChild>
            <Link to="/commerce/veille">
              <Radar className="h-4 w-4" />
              <span>
                Veille<span className="hidden sm:inline"> AO</span>
              </span>
            </Link>
          </Button>
        }
        headerExtra={<div className="hidden sm:block">{viewToggle}</div>}
        contentClassName="flex min-h-0 flex-col overflow-hidden"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {kpisCollapsed ? null : (
            <div className="relative shrink-0 px-3 pb-1 pt-1 sm:px-6">
              <CommerceKpiBar
                pipelineCount={actifs.length}
                montantPipeline={montantPipeline}
                gagnesCount={gagnes.length}
                montantGagne={montantGagne}
                active={kpiFilter}
                onToggle={(k) => setKpiFilter((prev) => (prev === k ? null : k))}
              />
              <CommerceSecteurKpiBar
                aos={scopedAos}
                activeSecteur={secteurFilter.length === 1 ? secteurFilter[0]! : null}
                onToggleSecteur={(code) =>
                  setSecteurFilter((prev) => (prev.length === 1 && prev[0] === code ? [] : [code]))
                }
              />
            </div>
          )}

          <div className="sticky top-0 z-10 shrink-0 border-b border-border/70 bg-background px-3 pb-0 pt-1 shadow-[0_1px_0_0_hsl(var(--border))] sm:px-6">
            <div className="mb-2 flex items-center gap-2 md:hidden">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Rechercher…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="h-9 bg-background pl-8 text-sm"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-9 shrink-0 px-2"
                aria-label={kpisCollapsed ? "Afficher les indicateurs" : "Masquer les indicateurs"}
                onClick={() => setKpisCollapsed(!kpisCollapsed)}
              >
                {kpisCollapsed ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronUp className="h-4 w-4" />
                )}
              </Button>
              <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="relative h-9 shrink-0 gap-1.5 px-2.5 md:hidden"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    Filtres
                    {activeFilterCount > 0 ? (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </Button>
                </SheetTrigger>
                <SheetContent side="bottom" className="max-h-[85dvh] rounded-t-xl">
                  <SheetHeader>
                    <SheetTitle>Filtres</SheetTitle>
                  </SheetHeader>
                  <div className="mt-4 space-y-4 overflow-y-auto pb-4">
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Affichage</p>
                      {viewToggle}
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Échéance</p>
                      <CommerceAoDateFilters
                        dateMax={dateMax}
                        preset={datePreset}
                        onDateMaxChange={setDateMax}
                        onPresetChange={setDatePreset}
                        onClear={() => {
                          setDateMax("");
                          setDatePreset(null);
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Secteurs</p>
                      <CommerceAoSecteurFilter
                        selected={secteurFilter}
                        onChange={setSecteurFilter}
                      />
                    </div>
                    <Button className="w-full" onClick={() => setFiltersOpen(false)}>
                      Appliquer
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
            <div className="-mx-3 mb-2 space-y-1.5 md:hidden">
              <div className="flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {(
                  [
                    "all",
                    "en_cours",
                    "analyse",
                    "non_traite",
                    "depose",
                    "gagne",
                    "perdu",
                    "abandonne",
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatutTab(tab)}
                    className={cn(
                      "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium",
                      statutTab === tab
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground",
                    )}
                  >
                    {tab !== "all" ? (
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          statutTab === tab ? "bg-primary-foreground" : AO_STATUT_STYLES[tab].dot,
                        )}
                      />
                    ) : null}
                    {tab === "all" ? "Tous" : AO_STATUT_LABELS[tab]}
                    <span className="tabular-nums opacity-70">{statusCounts[tab]}</span>
                  </button>
                ))}
              </div>
              {viewMode === "liste" ? (
                <div className="flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {(Object.keys(MOBILE_QUICK) as MobileQuickFilter[]).map((key) => {
                    const on = quick.includes(key);
                    const count = filtered.filter((ao) => MOBILE_QUICK[key].test(ao)).length;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setQuick(on ? quick.filter((k) => k !== key) : [...quick, key])
                        }
                        className={cn(
                          "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium",
                          on
                            ? MOBILE_QUICK[key].on
                            : "border-dashed border-border text-muted-foreground",
                        )}
                      >
                        {MOBILE_QUICK[key].label}
                        <span className="tabular-nums opacity-70">{count}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="mb-2 hidden flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2 md:flex">
              <div className="relative w-full sm:w-[280px] lg:w-[320px] xl:w-[360px]">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Rechercher titre, client, chiffreur, lieu…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="h-9 bg-background pl-9"
                />
              </div>
              <CommerceAoDateFilters
                dateMax={dateMax}
                preset={datePreset}
                onDateMaxChange={setDateMax}
                onPresetChange={setDatePreset}
                onClear={() => {
                  setDateMax("");
                  setDatePreset(null);
                }}
              />
              <div className="hidden h-6 w-px bg-border/80 lg:block" />
              <CommerceAoSecteurFilter selected={secteurFilter} onChange={setSecteurFilter} />
            </div>
            <div className="hidden items-center gap-3 md:flex">
              <div className="min-w-0 flex-1">
                {viewMode === "liste" ? (
                  <CommerceStatusTabs
                    active={statutTab}
                    counts={statusCounts}
                    onChange={setStatutTab}
                  />
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setKpisCollapsed(!kpisCollapsed)}
                title={kpisCollapsed ? "Afficher les indicateurs" : "Masquer les indicateurs"}
                className="mb-1 flex shrink-0 items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted"
              >
                <span className="inline-flex items-center gap-1 font-medium">
                  Indicateurs
                  {kpisCollapsed ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronUp className="h-4 w-4" />
                  )}
                </span>
              </button>
            </div>
          </div>

          {viewMode === "kanban" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {isLoading ? (
                <p className="px-4 py-4 text-sm text-muted-foreground sm:px-6">Chargement…</p>
              ) : filtered.length === 0 ? (
                <div className="mx-4 mt-2 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground sm:mx-6">
                  Aucun appel d&apos;offres pour ce filtre.
                </div>
              ) : (
                <CommerceAoKanban
                  items={filtered}
                  docCounts={docCounts}
                  onMoveStatut={moveAoStatut}
                  isMoving={upsert.isPending}
                  {...(isMobile ? { onCardSelect: openAoDetail } : {})}
                />
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-muted/30 px-3 pb-6 pt-3 md:hidden">
                {isLoading ? (
                  <p className="text-sm text-muted-foreground">Chargement…</p>
                ) : mobileRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Aucun appel d&apos;offres pour ce filtre.
                  </div>
                ) : (
                  mobileGroups.map((group) => (
                    <section key={group.statut} className="space-y-2">
                      <div
                        className={cn(
                          "flex items-center gap-2 px-1",
                          mobileGroups.length === 1 && "hidden",
                        )}
                      >
                        <span
                          className={cn("h-2 w-2 rounded-full", AO_STATUT_STYLES[group.statut].dot)}
                        />
                        <h3 className="text-xs font-semibold text-muted-foreground">
                          {AO_STATUT_LABELS[group.statut]}
                        </h3>
                        <span className="rounded-full bg-muted px-1.5 text-xs font-semibold tabular-nums text-foreground/70">
                          {group.items.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {group.items.map((ao) => (
                          <AoMobileCard
                            key={ao.id}
                            ao={ao}
                            docCount={docCounts[ao.id]}
                            showStatut={false}
                            onSelect={openAoDetail}
                          />
                        ))}
                      </div>
                    </section>
                  ))
                )}
              </div>

              <Card className="mx-4 mt-2 hidden min-h-0 flex-1 flex-col overflow-hidden shadow-sm sm:mx-6 md:flex">
                <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-sm text-muted-foreground">
                  <span>
                    {tableRows.length}
                    {tableRows.length !== filtered.length ? ` / ${filtered.length}` : ""} appel(s)
                    d&apos;offres
                  </span>
                  {colFilterCount > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-primary"
                      onClick={() => {
                        setColFilters({});
                        setColSort(null);
                      }}
                    >
                      Effacer filtres et tri des colonnes
                    </Button>
                  ) : null}
                  {canEdit ? (
                    <span className="hidden text-xs lg:inline">
                      · clic sur une cellule pour la modifier · flèches des en-têtes pour filtrer et
                      trier
                    </span>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto h-7 gap-1.5 text-xs"
                    disabled={exporting || tableRows.length === 0}
                    onClick={async () => {
                      setExporting(true);
                      try {
                        await exportAoSuiviXlsx(tableRows);
                      } finally {
                        setExporting(false);
                      }
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Exporter Excel
                  </Button>
                </div>
                <CardContent className="min-h-0 flex-1 overflow-auto p-0">
                  {isLoading ? (
                    <p className="p-4 text-sm text-muted-foreground">Chargement…</p>
                  ) : filtered.length === 0 ? (
                    <p className="py-12 text-center text-sm text-muted-foreground">
                      Aucun appel d&apos;offres pour ce filtre.
                    </p>
                  ) : (
                    <AoSuiviTable
                      aos={tableRows}
                      allAos={filtered}
                      filters={colFilters}
                      sort={colSort}
                      onFiltersChange={setColFilters}
                      onSortChange={setColSort}
                      docCounts={docCounts}
                      canEdit={canEdit}
                      showStatut={statutTab === "all"}
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          <div className="hidden shrink-0 items-center justify-between border-t px-4 py-1.5 text-[11px] text-muted-foreground sm:flex sm:px-6">
            <span>
              {filtered.length} élément(s)
              {viewMode === "kanban" ? " · glisser-déposer pour changer le statut" : ""}
              {syncLabel ? ` · Sync ERP ${syncLabel}` : ""}
            </span>
          </div>
        </div>
      </AppShell>

      <AoCreateWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        defaultSocieteId={defaultSocieteId}
      />

      <AoDetailSheet
        aoId={detailAoId}
        open={detailAoId != null}
        onOpenChange={(open) => {
          if (!open) setDetailAoId(null);
        }}
      />
    </>
  );
}
