import { useDeferredValue, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Download, HelpCircle, Loader2, Search, X } from "lucide-react";
import { AppShell, Panel } from "@/components/commerce/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Catalogue,
  TrouverPrix,
  type FiltreExpert,
  type SelectionPrix,
} from "@/components/commerce/BasePrixReponse";
import { supabase } from "@/integrations/supabase/client";
import { formatEuro } from "@/lib/bpuEngine";
import { cn } from "@/lib/utils";
import {
  ACTIVITE_LABELS,
  FAMILLE_LABELS,
  aDetail,
  correspond,
  exporterCsv,
  margePct,
  motsRecherche,
  normaliserTexte,
  normaliserUnite,
  prixComparables,
  regrouperArticles,
  statistiques,
  syntheseFournisseurs,
  syntheseReferentiel,
  TYPE_FOURNISSEUR_LABELS,
  coefVente,
  type Fournisseur,
  type SyntheseFournisseur,
  type Article,
  type ArticleRef,
  type SyntheseArticle,
  type PrixPoste,
  type PrixSource,
} from "@/lib/basePrix";

export const Route = createFileRoute("/commerce/prix")({
  component: BasePrixPage,
});

const NUM_COLS = [
  "quantite",
  "pu_ht",
  "montant_ht",
  "fourniture_ht",
  "heures_mo",
  "mo_ht",
  "materiel_ht",
  "sous_traitance_ht",
  "marge_nette_ht",
] as const;

const SELECT_POSTES =
  "id,source_id,numero,section,designation,unite,famille,fournisseur,sous_traitant,fichier,feuille,article_id,article_variante,fournisseur_id," +
  NUM_COLS.join(",");

function toNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function useBasePrix() {
  return useQuery({
    queryKey: ["base-prix"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: src, error: e1 } = await supabase
        .from("chiffrage_sources")
        .select("id,code,nom,client,activite,annee,ao_id,fichier_reponse")
        .order("nom");
      if (e1) throw e1;
      const { data: refs, error: e2 } = await supabase
        .from("prix_articles" as never)
        .select("id,code,libelle,activite,famille,unite,variante,priorite")
        .eq("actif", true)
        .order("priorite");
      if (e2) throw e2;
      const { data: fourn, error: e3 } = await supabase
        .from("fournisseurs_commerciaux" as never)
        .select("id,nom,type_fournisseur,specialites")
        .order("nom");
      if (e3) throw e3;
      const fournisseurs = (fourn ?? []) as unknown as Fournisseur[];
      const nomF = new Map(fournisseurs.map((f) => [f.id, f.nom]));
      const postes: PrixPoste[] = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("chiffrage_postes")
          .select(SELECT_POSTES)
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as Record<string, unknown>[];
        for (const r of rows) {
          const p = { ...r } as Record<string, unknown>;
          for (const c of NUM_COLS) p[c] = toNum(r[c]);
          const saisi = [r["fournisseur"], r["sous_traitant"]]
            .map((x) => (typeof x === "string" ? x.trim() : ""))
            .find((x) => x && x.toLowerCase() !== "x");
          p["fournisseur_nom"] =
            (typeof r["fournisseur_id"] === "string" ? nomF.get(r["fournisseur_id"]) : undefined) ??
            saisi ??
            null;
          postes.push(p as unknown as PrixPoste);
        }
        if (rows.length < PAGE) break;
      }
      return {
        sources: (src ?? []) as PrixSource[],
        refs: (refs ?? []) as unknown as ArticleRef[],
        fournisseurs,
        postes,
      };
    },
  });
}

type Vue = "referentiel" | "fournisseurs" | "articles" | "lignes" | "ao";
type Tri = "pertinence" | "pu_asc" | "pu_desc" | "ao";

const PAS = 150;

type Mode = "prix" | "catalogue" | "fournisseurs" | "expert";

const MODES: Array<{ id: Mode; label: string; aide: string }> = [
  { id: "prix", label: "Trouver un prix", aide: "Combien je mets pour cet article ?" },
  { id: "catalogue", label: "Catalogue", aide: "Tous les articles types par activité" },
  { id: "fournisseurs", label: "Fournisseurs", aide: "Qui fournit quoi, à quel prix d'achat" },
  { id: "expert", label: "Toutes les données", aide: "Filtres, tableaux bruts et export" },
];

function BasePrixPage() {
  const { data, isLoading, error } = useBasePrix();
  const [mode, setMode] = useState<Mode>("prix");
  const [selection, setSelection] = useState<SelectionPrix | null>(null);
  const [filtreExpert, setFiltreExpert] = useState<FiltreExpert>({});
  const [cleExpert, setCleExpert] = useState(0);
  const [fournOuvert, setFournOuvert] = useState<SyntheseFournisseur | null>(null);

  const postes = useMemo(() => data?.postes ?? [], [data]);
  const sources = useMemo(() => data?.sources ?? [], [data]);
  const refs = useMemo(() => data?.refs ?? [], [data]);
  const fournisseurs = useMemo(() => data?.fournisseurs ?? [], [data]);
  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const refById = useMemo(() => new Map(refs.map((r) => [r.id, r])), [refs]);
  const syntheses = useMemo(() => syntheseReferentiel(postes, refs), [postes, refs]);
  const parFournisseur = useMemo(
    () => syntheseFournisseurs(postes, fournisseurs, refById),
    [postes, fournisseurs, refById],
  );

  function ouvrirExpert(f: FiltreExpert) {
    setFiltreExpert(f);
    setCleExpert((k) => k + 1);
    setMode("expert");
  }

  const sousTitre = data
    ? `${postes.length.toLocaleString("fr-FR")} prix issus de ${sources.length} AO`
    : undefined;

  return (
    <AppShell title="Base de prix" {...(sousTitre ? { subtitle: sousTitre } : {})}>
      {isLoading ? (
        <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Chargement des prix…
        </div>
      ) : error || !data ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Impossible de charger la base de prix : {(error as Error | null)?.message ?? "inconnu"}
        </p>
      ) : (
        <div className="mx-auto max-w-6xl space-y-5">
          <nav className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/30 p-1 sm:grid-cols-4">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (m.id === "expert" && mode !== "expert") {
                    setFiltreExpert({});
                    setCleExpert((k) => k + 1);
                  }
                  setMode(m.id);
                }}
                className={cn(
                  "rounded-lg px-3 py-2 text-left transition-colors",
                  mode === m.id
                    ? "bg-background shadow-sm"
                    : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                )}
              >
                <span className="block text-sm font-semibold">{m.label}</span>
                <span className="hidden text-[11px] leading-tight opacity-80 sm:block">
                  {m.aide}
                </span>
              </button>
            ))}
          </nav>

          {mode === "prix" ? (
            <TrouverPrix
              postes={postes}
              sourceById={sourceById}
              syntheses={syntheses}
              selection={selection}
              onSelection={setSelection}
              onVoirLignes={ouvrirExpert}
            />
          ) : mode === "catalogue" ? (
            <Catalogue
              syntheses={syntheses}
              onChoisir={(refId) => {
                setSelection({ kind: "ref", refId, variante: null });
                setMode("prix");
              }}
            />
          ) : mode === "fournisseurs" ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Fournisseurs cités dans les chiffrages. Clique sur un fournisseur pour voir ses
                articles, ses prix d'achat et le coefficient appliqué.
              </p>
              <VueFournisseurs lignes={parFournisseur} onOuvrir={setFournOuvert} />
            </div>
          ) : (
            <ExplorateurExpert key={cleExpert} data={data} initial={filtreExpert} />
          )}

          <AideLecture postes={postes} nbSources={sources.length} nbRefs={refs.length} />
        </div>
      )}

      <FicheFournisseur
        synthese={fournOuvert}
        onClose={() => setFournOuvert(null)}
        sourceById={sourceById}
        onVoirLignes={(id) => {
          setFournOuvert(null);
          ouvrirExpert({ fournisseurId: id });
        }}
      />
    </AppShell>
  );
}

type DonneesPrix = NonNullable<ReturnType<typeof useBasePrix>["data"]>;

/** Explorateur complet (mode expert) : filtres, onglets et tableaux bruts. */
function ExplorateurExpert({
  data,
  initial,
}: {
  data: DonneesPrix;
  initial?: { refId?: string; fournisseurId?: string; q?: string };
}) {
  const sources = useMemo(() => data?.sources ?? [], [data]);
  const postes = useMemo(() => data?.postes ?? [], [data]);
  const refs = useMemo(() => data?.refs ?? [], [data]);
  const fournisseurs = useMemo(() => data?.fournisseurs ?? [], [data]);
  const refById = useMemo(() => new Map(refs.map((r) => [r.id, r])), [refs]);
  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  const [q, setQ] = useState(initial?.q ?? "");
  const qDiff = useDeferredValue(q);
  const [activite, setActivite] = useState<string>("");
  const [famille, setFamille] = useState<string>("");
  const [unite, setUnite] = useState<string>("");
  const [sourceId, setSourceId] = useState<string>("");
  const [refId, setRefId] = useState<string>(initial?.refId ?? "");
  const [refOuvert, setRefOuvert] = useState<SyntheseArticle | null>(null);
  const [fournisseurId, setFournisseurId] = useState<string>(initial?.fournisseurId ?? "");
  const [fournOuvert, setFournOuvert] = useState<SyntheseFournisseur | null>(null);
  const [avecDetail, setAvecDetail] = useState(false);
  const [vue, setVue] = useState<Vue>(
    initial?.refId || initial?.fournisseurId ? "lignes" : "referentiel",
  );
  const [tri, setTri] = useState<Tri>("pertinence");
  const [limite, setLimite] = useState(PAS);
  const [articleOuvert, setArticleOuvert] = useState<Article | null>(null);

  // Texte de recherche normalisé, calculé une seule fois par ligne.
  const index = useMemo(
    () =>
      new Map(
        postes.map((p) => [
          p.id,
          normaliserTexte(
            [
              p.designation,
              p.section,
              p.fournisseur_nom,
              p.fournisseur,
              p.sous_traitant,
              p.numero,
              p.article_id ? refById.get(p.article_id)?.libelle : null,
            ].join(" "),
          ),
        ]),
      ),
    [postes, refById],
  );

  const filtres = useMemo(() => {
    const mots = motsRecherche(qDiff);
    return postes.filter((p) => {
      const s = sourceById.get(p.source_id);
      if (activite && s?.activite !== activite) return false;
      if (sourceId && p.source_id !== sourceId) return false;
      if (
        fournisseurId &&
        (fournisseurId === "_aucun" ? p.fournisseur_id != null : p.fournisseur_id !== fournisseurId)
      )
        return false;
      if (refId && (refId === "_aucun" ? p.article_id != null : p.article_id !== refId))
        return false;
      if (famille && (famille === "_aucune" ? p.famille != null : p.famille !== famille))
        return false;
      if (unite && normaliserUnite(p.unite) !== unite) return false;
      if (avecDetail && !aDetail(p)) return false;
      if (mots.length && !correspond(index.get(p.id) ?? "", mots)) return false;
      return true;
    });
  }, [
    postes,
    sourceById,
    activite,
    sourceId,
    refId,
    fournisseurId,
    famille,
    unite,
    avecDetail,
    qDiff,
    index,
  ]);

  const referentiel = useMemo(() => {
    const r = syntheseReferentiel(filtres, refs);
    if (tri === "pu_asc") r.sort((a, b) => (a.stats?.mediane ?? 0) - (b.stats?.mediane ?? 0));
    else if (tri === "pu_desc") r.sort((a, b) => (b.stats?.mediane ?? 0) - (a.stats?.mediane ?? 0));
    else r.sort((a, b) => b.postes.length - a.postes.length);
    return r;
  }, [filtres, refs, tri]);
  const parFournisseur = useMemo(
    () => syntheseFournisseurs(filtres, fournisseurs, refById),
    [filtres, fournisseurs, refById],
  );
  const nbNonRattachees = useMemo(() => filtres.filter((p) => !p.article_id).length, [filtres]);

  const unitesDispo = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of postes) {
      const u = normaliserUnite(p.unite);
      c.set(u, (c.get(u) ?? 0) + 1);
    }
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
  }, [postes]);

  const synthese = useMemo(() => {
    const parUnite = new Map<string, number>();
    for (const p of filtres) {
      const u = normaliserUnite(p.unite);
      parUnite.set(u, (parUnite.get(u) ?? 0) + 1);
    }
    const [uniteMaj, nbMaj] = [...parUnite.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    const stats = statistiques(
      filtres.filter((p) => normaliserUnite(p.unite) === uniteMaj).map((p) => p.pu_ht ?? NaN),
    );
    const marges = filtres.map(margePct).filter((m): m is number => m != null);
    return {
      nbSources: new Set(filtres.map((p) => p.source_id)).size,
      nbDetail: filtres.filter(aDetail).length,
      uniteMaj,
      nbMaj,
      stats,
      margeMoy: marges.length ? marges.reduce((a, b) => a + b, 0) / marges.length : null,
      nbMarges: marges.length,
    };
  }, [filtres]);

  const articles = useMemo(() => {
    const a = regrouperArticles(filtres);
    if (tri === "pu_asc") a.sort((x, y) => (x.stats?.mediane ?? 0) - (y.stats?.mediane ?? 0));
    else if (tri === "pu_desc") a.sort((x, y) => (y.stats?.mediane ?? 0) - (x.stats?.mediane ?? 0));
    else
      a.sort(
        (x, y) =>
          y.nbSources - x.nbSources ||
          y.postes.length - x.postes.length ||
          x.designation.localeCompare(y.designation, "fr"),
      );
    return a;
  }, [filtres, tri]);

  const lignesTriees = useMemo(() => {
    const l = [...filtres];
    if (tri === "pu_asc") l.sort((a, b) => (a.pu_ht ?? 0) - (b.pu_ht ?? 0));
    else if (tri === "pu_desc") l.sort((a, b) => (b.pu_ht ?? 0) - (a.pu_ht ?? 0));
    else if (tri === "ao")
      l.sort((a, b) =>
        (sourceById.get(a.source_id)?.nom ?? "").localeCompare(
          sourceById.get(b.source_id)?.nom ?? "",
          "fr",
        ),
      );
    return l;
  }, [filtres, tri, sourceById]);

  const parAo = useMemo(() => {
    const m = new Map<string, PrixPoste[]>();
    for (const p of filtres) {
      const arr = m.get(p.source_id);
      if (arr) arr.push(p);
      else m.set(p.source_id, [p]);
    }
    return [...m.entries()]
      .map(([id, arr]) => ({
        source: sourceById.get(id),
        id,
        n: arr.length,
        montant: arr.reduce((t, p) => t + (p.montant_ht ?? 0), 0),
        nbDetail: arr.filter(aDetail).length,
      }))
      .sort((a, b) => b.n - a.n);
  }, [filtres, sourceById]);

  const filtresActifs = Boolean(
    q || activite || famille || unite || sourceId || refId || fournisseurId || avecDetail,
  );

  function reinitialiser() {
    setQ("");
    setActivite("");
    setFamille("");
    setUnite("");
    setSourceId("");
    setRefId("");
    setFournisseurId("");
    setAvecDetail(false);
    setLimite(PAS);
  }

  function exporter() {
    const csv = exporterCsv(lignesTriees, sourceById);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `base-prix-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            className="gap-2"
            onClick={exporter}
            disabled={!filtres.length}
          >
            <Download className="h-4 w-4" />
            Exporter en CSV ({filtres.length.toLocaleString("fr-FR")} lignes)
          </Button>
        </div>

        {/* Recherche et filtres */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-11 pl-9 text-base"
              placeholder="Rechercher un article : massif candélabre, lanterne LED, câble 4x16, enrobé…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimite(PAS);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-lg border bg-muted/30 p-0.5">
              {["", "ep", "vrd", "cfo", "illuminations"].map((a) => (
                <button
                  key={a || "toutes"}
                  type="button"
                  onClick={() => {
                    setActivite(a);
                    setSourceId("");
                    setLimite(PAS);
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    activite === a
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {a ? ACTIVITE_LABELS[a] : "Toutes activités"}
                </button>
              ))}
            </div>
            <Filtre
              value={refId}
              onChange={(v) => {
                setRefId(v);
                setLimite(PAS);
              }}
              placeholder="Tous les articles types"
              options={[
                ...refs
                  .filter((r) => !activite || !r.activite || r.activite === activite)
                  .map((r) => ({ value: r.id, label: r.libelle }))
                  .sort((a, b) => a.label.localeCompare(b.label, "fr")),
                { value: "_aucun", label: "Non rattachées" },
              ]}
              className="max-w-[240px]"
            />
            <Filtre
              value={fournisseurId}
              onChange={(v) => {
                setFournisseurId(v);
                setLimite(PAS);
              }}
              placeholder="Tous les fournisseurs"
              options={[
                ...fournisseurs.map((f) => ({ value: f.id, label: f.nom })),
                { value: "_aucun", label: "Sans fournisseur connu" },
              ]}
              className="max-w-[200px]"
            />
            <Filtre
              value={famille}
              onChange={(v) => {
                setFamille(v);
                setLimite(PAS);
              }}
              placeholder="Toutes familles"
              options={[
                ...Object.entries(FAMILLE_LABELS).map(([k, l]) => ({ value: k, label: l })),
                { value: "_aucune", label: "Sans famille" },
              ]}
            />
            <Filtre
              value={unite}
              onChange={(v) => {
                setUnite(v);
                setLimite(PAS);
              }}
              placeholder="Toutes unités"
              options={unitesDispo.map(([u, n]) => ({ value: u, label: `${u} (${n})` }))}
            />
            <Filtre
              value={sourceId}
              onChange={(v) => {
                setSourceId(v);
                setLimite(PAS);
              }}
              placeholder="Tous les AO"
              options={sources
                .filter((s) => !activite || s.activite === activite)
                .map((s) => ({ value: s.id, label: s.nom }))}
              className="max-w-[260px]"
            />
            <label className="flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs">
              <Switch
                checked={avecDetail}
                onCheckedChange={(v) => {
                  setAvecDetail(v);
                  setLimite(PAS);
                }}
              />
              Avec achat / main-d'œuvre
            </label>
            {filtresActifs ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 text-xs"
                onClick={reinitialiser}
              >
                <X className="h-3.5 w-3.5" /> Effacer
              </Button>
            ) : null}
          </div>
        </div>

        {/* Synthèse de la sélection */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi
            label="Lignes de prix"
            valeur={filtres.length.toLocaleString("fr-FR")}
            detail={`${synthese.nbSources} AO`}
          />
          <Kpi
            label={`Prix médian${synthese.uniteMaj && synthese.uniteMaj !== "—" ? ` (€/${synthese.uniteMaj})` : ""}`}
            valeur={synthese.stats ? formatEuro(synthese.stats.mediane) : "—"}
            detail={
              synthese.stats
                ? `sur ${synthese.nbMaj} ligne(s) en ${synthese.uniteMaj}`
                : "aucune ligne"
            }
          />
          <Kpi
            label="Moitié des prix entre"
            valeur={
              synthese.stats
                ? `${formatEuro(synthese.stats.q1, 0)} et ${formatEuro(synthese.stats.q3, 0)}`
                : "—"
            }
            detail={
              synthese.stats
                ? `min ${formatEuro(synthese.stats.min)} · max ${formatEuro(synthese.stats.max)}`
                : ""
            }
          />
          <Kpi
            label="Avec détail achat / MO"
            valeur={
              filtres.length ? `${Math.round((synthese.nbDetail / filtres.length) * 100)} %` : "—"
            }
            detail={`${synthese.nbDetail.toLocaleString("fr-FR")} ligne(s)`}
          />
          <Kpi
            label="Marge nette moyenne"
            valeur={synthese.margeMoy != null ? `${synthese.margeMoy.toFixed(1)} %` : "—"}
            detail={
              synthese.nbMarges ? `sur ${synthese.nbMarges} ligne(s) connues` : "non renseignée"
            }
          />
        </div>

        {synthese.stats && unite === "" && synthese.nbMaj < filtres.length ? (
          <p className="text-xs text-muted-foreground">
            Les prix sont dans plusieurs unités : la synthèse porte sur l'unité la plus fréquente (
            {synthese.uniteMaj}). Choisis une unité pour comparer des prix comparables.
          </p>
        ) : null}

        {/* Vues */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            value={vue}
            onValueChange={(v) => {
              setVue(v as Vue);
              setLimite(PAS);
            }}
          >
            <TabsList>
              <TabsTrigger value="referentiel">Articles types ({referentiel.length})</TabsTrigger>
              <TabsTrigger value="articles">
                Par libellé ({articles.length.toLocaleString("fr-FR")})
              </TabsTrigger>
              <TabsTrigger value="lignes">Toutes les lignes</TabsTrigger>
              <TabsTrigger value="fournisseurs">Fournisseurs ({parFournisseur.length})</TabsTrigger>
              <TabsTrigger value="ao">Par AO ({parAo.length})</TabsTrigger>
            </TabsList>
          </Tabs>
          {vue !== "ao" ? (
            <Filtre
              value={tri}
              onChange={(v) => setTri((v || "pertinence") as Tri)}
              placeholder=""
              options={[
                {
                  value: "pertinence",
                  label: vue === "articles" ? "Les plus fréquents" : "Ordre d'origine",
                },
                { value: "pu_asc", label: "Prix croissant" },
                { value: "pu_desc", label: "Prix décroissant" },
                ...(vue === "lignes" ? [{ value: "ao", label: "Par AO" }] : []),
              ]}
              sansVide
            />
          ) : null}
        </div>

        {vue === "referentiel" ? (
          <VueReferentiel
            lignes={referentiel}
            nbNonRattachees={nbNonRattachees}
            onOuvrir={setRefOuvert}
            onNonRattachees={() => {
              setRefId("_aucun");
              setVue("articles");
              setLimite(PAS);
            }}
          />
        ) : vue === "articles" ? (
          <VueArticles
            articles={articles.slice(0, limite)}
            total={articles.length}
            onOuvrir={setArticleOuvert}
          />
        ) : vue === "fournisseurs" ? (
          <VueFournisseurs lignes={parFournisseur} onOuvrir={setFournOuvert} />
        ) : vue === "lignes" ? (
          <VueLignes
            lignes={lignesTriees.slice(0, limite)}
            total={lignesTriees.length}
            sourceById={sourceById}
            onOuvrir={(p) =>
              setArticleOuvert(
                regrouperArticles(filtres).find((a) => a.postes.some((x) => x.id === p.id)) ?? null,
              )
            }
          />
        ) : (
          <VueAo
            lignes={parAo}
            onChoisir={(id) => {
              setSourceId(id);
              setVue("lignes");
              setLimite(PAS);
            }}
          />
        )}

        {vue !== "ao" &&
        vue !== "referentiel" &&
        limite < (vue === "articles" ? articles.length : lignesTriees.length) ? (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={() => setLimite((l) => l + PAS * 2)}>
              Afficher plus
            </Button>
          </div>
        ) : null}
      </div>

      <FicheFournisseur
        synthese={fournOuvert}
        onClose={() => setFournOuvert(null)}
        sourceById={sourceById}
        onVoirLignes={(id) => {
          setFournOuvert(null);
          setFournisseurId(id);
          setVue("lignes");
          setLimite(PAS);
        }}
      />

      <FicheReferentiel
        synthese={refOuvert}
        onClose={() => setRefOuvert(null)}
        sourceById={sourceById}
        onVoirLignes={(id) => {
          setRefOuvert(null);
          setRefId(id);
          setVue("lignes");
          setLimite(PAS);
        }}
      />

      <FicheArticle
        article={articleOuvert}
        onClose={() => setArticleOuvert(null)}
        postes={postes}
        sourceById={sourceById}
      />
    </>
  );
}

function Filtre({
  value,
  onChange,
  placeholder,
  options,
  className,
  sansVide,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
  className?: string;
  sansVide?: boolean;
}) {
  return (
    <select
      className={cn(
        "h-8 rounded-lg border bg-background px-2 text-xs",
        value && !sansVide ? "border-primary/60 text-foreground" : "text-muted-foreground",
        className,
      )}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {sansVide ? null : <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Kpi({ label, valeur, detail }: { label: string; valeur: string; detail?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-card px-3.5 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums leading-tight">{valeur}</p>
      {detail ? <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

/** Barre min–max avec la zone où se trouve la moitié des prix et la médiane. */
function Fourchette({ article }: { article: Article }) {
  const s = article.stats;
  if (!s || s.n < 2 || s.max === s.min) return null;
  const pos = (v: number) => `${((v - s.min) / (s.max - s.min)) * 100}%`;
  return (
    <div className="relative h-1.5 w-24 rounded-full bg-muted" title="min · moitié des prix · max">
      <div
        className="absolute inset-y-0 rounded-full bg-primary/30"
        style={{ left: pos(s.q1), width: `calc(${pos(s.q3)} - ${pos(s.q1)})` }}
      />
      <div className="absolute -top-0.5 h-2.5 w-0.5 bg-primary" style={{ left: pos(s.mediane) }} />
    </div>
  );
}

function VueArticles({
  articles,
  total,
  onOuvrir,
}: {
  articles: Article[];
  total: number;
  onOuvrir: (a: Article) => void;
}) {
  return (
    <Panel
      title={`${total.toLocaleString("fr-FR")} article(s)`}
      description="Lignes de même libellé et même unité regroupées. Clique pour voir le détail et les prix comparables."
      bodyClassName="p-0"
    >
      {articles.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">Aucun prix ne correspond.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Désignation</TableHead>
              <TableHead className="w-16">Unité</TableHead>
              <TableHead className="w-16 text-right">AO</TableHead>
              <TableHead className="w-28 text-right">Min</TableHead>
              <TableHead className="w-28 text-right">Médian</TableHead>
              <TableHead className="w-28 text-right">Max</TableHead>
              <TableHead className="hidden w-28 lg:table-cell" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {articles.map((a) => (
              <TableRow
                key={a.cle}
                className="cursor-pointer hover:bg-muted/40"
                onClick={() => onOuvrir(a)}
              >
                <TableCell className="max-w-[520px]">
                  <p className="line-clamp-2 text-sm">{a.designation}</p>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{a.unite}</TableCell>
                <TableCell className="text-right tabular-nums">{a.nbSources}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {a.stats && a.stats.n > 1 ? formatEuro(a.stats.min) : ""}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {a.stats ? formatEuro(a.stats.mediane) : ""}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {a.stats && a.stats.n > 1 ? formatEuro(a.stats.max) : ""}
                </TableCell>
                <TableCell className="hidden lg:table-cell">
                  <Fourchette article={a} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

function VueLignes({
  lignes,
  total,
  sourceById,
  onOuvrir,
}: {
  lignes: PrixPoste[];
  total: number;
  sourceById: Map<string, PrixSource>;
  onOuvrir: (p: PrixPoste) => void;
}) {
  return (
    <Panel title={`${total.toLocaleString("fr-FR")} ligne(s)`} bodyClassName="p-0">
      {lignes.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">Aucun prix ne correspond.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Désignation</TableHead>
              <TableHead className="w-48">AO</TableHead>
              <TableHead className="w-14">Unité</TableHead>
              <TableHead className="w-24 text-right">PU HT</TableHead>
              <TableHead className="hidden w-24 text-right xl:table-cell">Achat</TableHead>
              <TableHead className="hidden w-16 text-right xl:table-cell">MO (h)</TableHead>
              <TableHead className="hidden w-20 text-right xl:table-cell">Marge</TableHead>
              <TableHead className="hidden w-32 xl:table-cell">Fournisseur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lignes.map((p) => {
              const s = sourceById.get(p.source_id);
              const m = margePct(p);
              return (
                <TableRow
                  key={p.id}
                  className="cursor-pointer hover:bg-muted/40"
                  onClick={() => onOuvrir(p)}
                >
                  <TableCell className="max-w-[460px]">
                    <p className="line-clamp-2 text-sm">{p.designation}</p>
                    {p.section ? (
                      <p className="truncate text-[11px] text-muted-foreground">{p.section}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="max-w-[12rem]">
                    <p className="truncate text-xs">{s?.client ?? s?.nom}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {[s?.activite ? ACTIVITE_LABELS[s.activite] : null, s?.annee]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {normaliserUnite(p.unite)}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatEuro(p.pu_ht)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums xl:table-cell">
                    {formatEuro(p.fourniture_ht)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums xl:table-cell">
                    {p.heures_mo != null
                      ? p.heures_mo.toLocaleString("fr-FR", { maximumFractionDigits: 2 })
                      : ""}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums xl:table-cell">
                    {m != null ? `${m.toFixed(1)} %` : ""}
                  </TableCell>
                  <TableCell className="hidden max-w-[8rem] truncate text-xs xl:table-cell">
                    {p.fournisseur_nom ?? ""}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

function VueAo({
  lignes,
  onChoisir,
}: {
  lignes: Array<{
    source: PrixSource | undefined;
    id: string;
    n: number;
    montant: number;
    nbDetail: number;
  }>;
  onChoisir: (id: string) => void;
}) {
  return (
    <Panel
      title={`${lignes.length} AO`}
      description="Clique sur un AO pour voir ses lignes de prix."
      bodyClassName="p-0"
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>AO</TableHead>
            <TableHead className="w-32">Activité</TableHead>
            <TableHead className="w-16">Année</TableHead>
            <TableHead className="w-20 text-right">Lignes</TableHead>
            <TableHead className="w-32 text-right">Montant chiffré</TableHead>
            <TableHead className="w-28 text-right">Avec détail</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lignes.map((l) => (
            <TableRow
              key={l.id}
              className="cursor-pointer hover:bg-muted/40"
              onClick={() => onChoisir(l.id)}
            >
              <TableCell>
                <p className="text-sm font-medium">{l.source?.nom}</p>
                <p className="text-[11px] text-muted-foreground">{l.source?.client}</p>
              </TableCell>
              <TableCell className="text-xs">
                {l.source?.activite ? ACTIVITE_LABELS[l.source.activite] : ""}
              </TableCell>
              <TableCell className="text-xs">{l.source?.annee}</TableCell>
              <TableCell className="text-right tabular-nums">{l.n}</TableCell>
              <TableCell className="text-right tabular-nums">
                {l.montant ? formatEuro(l.montant, 0) : ""}
              </TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">
                {Math.round((l.nbDetail / l.n) * 100)} %
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

function FicheArticle({
  article,
  onClose,
  postes,
  sourceById,
}: {
  article: Article | null;
  onClose: () => void;
  postes: PrixPoste[];
  sourceById: Map<string, PrixSource>;
}) {
  const comparables = useMemo(() => {
    const ref = article?.postes[0];
    if (!article || !ref) return [];
    return prixComparables(ref, postes, new Set(article.postes.map((p) => p.id)));
  }, [article, postes]);

  const statsGlobales = useMemo(() => {
    if (!article) return null;
    return statistiques(
      [...article.postes, ...comparables.map((c) => c.poste)].map((p) => p.pu_ht ?? NaN),
    );
  }, [article, comparables]);

  return (
    <Sheet open={article != null} onOpenChange={(o) => (o ? null : onClose())}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {article ? (
          <>
            <SheetHeader>
              <SheetTitle className="pr-6 text-base leading-snug">{article.designation}</SheetTitle>
              <SheetDescription>
                Unité : {article.unite} · {article.postes.length} prix dans {article.nbSources} AO
              </SheetDescription>
            </SheetHeader>

            {statsGlobales ? (
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Kpi
                  label="Prix médian"
                  valeur={formatEuro(statsGlobales.mediane)}
                  detail={`sur ${statsGlobales.n} prix`}
                />
                <Kpi
                  label="Moitié entre"
                  valeur={`${formatEuro(statsGlobales.q1, 0)} – ${formatEuro(statsGlobales.q3, 0)}`}
                />
                <Kpi
                  label="Extrêmes"
                  valeur={`${formatEuro(statsGlobales.min, 0)} – ${formatEuro(statsGlobales.max, 0)}`}
                />
              </div>
            ) : null}
            {comparables.length ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Synthèse calculée sur ce libellé et les {comparables.length} libellé(s) proche(s)
                ci-dessous.
              </p>
            ) : null}

            <h3 className="mb-2 mt-6 text-sm font-semibold">Prix pratiqués pour ce libellé</h3>
            <TablePrix postes={article.postes} sourceById={sourceById} />

            <h3 className="mb-1 mt-6 text-sm font-semibold">
              Prix comparables (libellés proches, même unité)
            </h3>
            {comparables.length ? (
              <TablePrix
                postes={comparables.map((c) => c.poste)}
                sourceById={sourceById}
                avecDesignation
                scores={new Map(comparables.map((c) => [c.poste.id, c.score]))}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Aucun libellé proche trouvé.</p>
            )}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function TablePrix({
  postes,
  sourceById,
  avecDesignation,
  scores,
}: {
  postes: PrixPoste[];
  sourceById: Map<string, PrixSource>;
  avecDesignation?: boolean;
  scores?: Map<string, number>;
}) {
  const tries = [...postes].sort((a, b) => (a.pu_ht ?? 0) - (b.pu_ht ?? 0));
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            {avecDesignation ? <TableHead>Libellé</TableHead> : null}
            <TableHead>AO</TableHead>
            <TableHead className="text-right">PU HT</TableHead>
            <TableHead className="text-right">Achat</TableHead>
            <TableHead className="text-right">Coef.</TableHead>
            <TableHead className="text-right">MO</TableHead>
            <TableHead className="text-right">Marge</TableHead>
            <TableHead>Fournisseur</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tries.map((p) => {
            const s = sourceById.get(p.source_id);
            const m = margePct(p);
            return (
              <TableRow key={p.id}>
                {avecDesignation ? (
                  <TableCell className="max-w-[260px]">
                    <p className="line-clamp-2 text-xs">{p.designation}</p>
                    {scores?.get(p.id) != null ? (
                      <p className="text-[10px] text-muted-foreground">
                        proximité {Math.round((scores.get(p.id) ?? 0) * 100)} %
                      </p>
                    ) : null}
                  </TableCell>
                ) : null}
                <TableCell className="max-w-[200px]">
                  <p className="truncate text-xs" title={s?.nom}>
                    {s?.client ?? s?.nom}
                  </p>
                  <p className="truncate text-[10px] text-muted-foreground" title={p.fichier ?? ""}>
                    {[
                      s?.annee,
                      p.quantite != null ? `qté ${p.quantite.toLocaleString("fr-FR")}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </TableCell>
                <TableCell className="text-right text-sm font-semibold tabular-nums">
                  {formatEuro(p.pu_ht)}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {formatEuro(p.fourniture_ht)}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {fmtCoef(coefVente(p))}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {p.mo_ht != null ? formatEuro(p.mo_ht) : ""}
                  {p.heures_mo != null ? (
                    <span className="block text-[10px] text-muted-foreground">
                      {p.heures_mo.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} h
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {m != null ? `${m.toFixed(1)} %` : ""}
                </TableCell>
                <TableCell className="max-w-[120px] truncate text-xs">
                  {p.fournisseur_nom ?? ""}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function VueReferentiel({
  lignes,
  nbNonRattachees,
  onOuvrir,
  onNonRattachees,
}: {
  lignes: SyntheseArticle[];
  nbNonRattachees: number;
  onOuvrir: (a: SyntheseArticle) => void;
  onNonRattachees: () => void;
}) {
  return (
    <Panel
      title={`${lignes.length} article(s) type(s)`}
      description="Chaque prix est rattaché à un article type, quel que soit son libellé. Le prix médian porte sur l'unité principale de l'article. Clique pour le détail par section, hauteur ou puissance."
      bodyClassName="p-0"
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Article type</TableHead>
            <TableHead className="hidden w-40 md:table-cell">Famille</TableHead>
            <TableHead className="w-20 text-right">Prix</TableHead>
            <TableHead className="w-14 text-right">AO</TableHead>
            <TableHead className="w-16">Unité</TableHead>
            <TableHead className="w-28 text-right">Médian</TableHead>
            <TableHead className="hidden w-44 text-right lg:table-cell">
              Moitié des prix entre
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lignes.map((l) => (
            <TableRow
              key={l.ref.id}
              className="cursor-pointer hover:bg-muted/40"
              onClick={() => onOuvrir(l)}
            >
              <TableCell>
                <p className="text-sm font-medium">{l.ref.libelle}</p>
                {l.variantes.length > 1 ? (
                  <p className="text-[11px] text-muted-foreground">
                    {l.variantes.length} variantes (
                    {l.variantes
                      .slice(0, 4)
                      .map((v) => v.variante)
                      .join(", ")}
                    {l.variantes.length > 4 ? "…" : ""})
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                {l.ref.famille ? (FAMILLE_LABELS[l.ref.famille] ?? l.ref.famille) : ""}
              </TableCell>
              <TableCell className="text-right tabular-nums">{l.postes.length}</TableCell>
              <TableCell className="text-right tabular-nums">{l.nbSources}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{l.uniteMaj}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">
                {l.stats ? formatEuro(l.stats.mediane) : ""}
              </TableCell>
              <TableCell className="hidden text-right text-xs tabular-nums text-muted-foreground lg:table-cell">
                {l.stats && l.stats.n > 1
                  ? `${formatEuro(l.stats.q1, 0)} – ${formatEuro(l.stats.q3, 0)}`
                  : ""}
              </TableCell>
            </TableRow>
          ))}
          {nbNonRattachees > 0 ? (
            <TableRow className="cursor-pointer hover:bg-muted/40" onClick={onNonRattachees}>
              <TableCell colSpan={7} className="text-sm text-muted-foreground">
                {nbNonRattachees.toLocaleString("fr-FR")} ligne(s) pas encore rattachée(s) à un
                article type : voir le détail
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </Panel>
  );
}

function FicheReferentiel({
  synthese,
  onClose,
  sourceById,
  onVoirLignes,
}: {
  synthese: SyntheseArticle | null;
  onClose: () => void;
  sourceById: Map<string, PrixSource>;
  onVoirLignes: (refId: string) => void;
}) {
  const [variante, setVariante] = useState<string | null>(null);
  const affichees = useMemo(() => {
    if (!synthese) return [];
    if (!variante) return synthese.postes;
    return synthese.variantes.find((v) => v.variante === variante)?.postes ?? [];
  }, [synthese, variante]);

  return (
    <Sheet
      open={synthese != null}
      onOpenChange={(o) => {
        if (!o) {
          setVariante(null);
          onClose();
        }
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {synthese ? (
          <>
            <SheetHeader>
              <SheetTitle className="pr-6 text-base leading-snug">
                {synthese.ref.libelle}
              </SheetTitle>
              <SheetDescription>
                {synthese.postes.length} prix dans {synthese.nbSources} AO · unité principale :{" "}
                {synthese.uniteMaj} ({synthese.nbUniteMaj} prix)
              </SheetDescription>
            </SheetHeader>

            {synthese.stats ? (
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Kpi
                  label={`Prix médian (€/${synthese.uniteMaj})`}
                  valeur={formatEuro(synthese.stats.mediane)}
                  detail={`sur ${synthese.stats.n} prix`}
                />
                <Kpi
                  label="Moitié entre"
                  valeur={`${formatEuro(synthese.stats.q1, 0)} – ${formatEuro(synthese.stats.q3, 0)}`}
                />
                <Kpi
                  label="Extrêmes"
                  valeur={`${formatEuro(synthese.stats.min, 0)} – ${formatEuro(synthese.stats.max, 0)}`}
                />
              </div>
            ) : null}

            {synthese.variantes.length ? (
              <>
                <h3 className="mb-2 mt-6 text-sm font-semibold">
                  Par{" "}
                  {synthese.ref.variante === "section"
                    ? "section"
                    : synthese.ref.variante === "hauteur"
                      ? "hauteur"
                      : "puissance"}{" "}
                  (en {synthese.uniteMaj})
                </h3>
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Variante</TableHead>
                        <TableHead className="text-right">Prix</TableHead>
                        <TableHead className="text-right">Min</TableHead>
                        <TableHead className="text-right">Médian</TableHead>
                        <TableHead className="text-right">Max</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {synthese.variantes.map((v) => (
                        <TableRow
                          key={v.variante}
                          className={cn(
                            "cursor-pointer hover:bg-muted/40",
                            variante === v.variante && "bg-primary/5",
                          )}
                          onClick={() => setVariante(variante === v.variante ? null : v.variante)}
                        >
                          <TableCell className="text-sm font-medium">{v.variante}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {v.postes.length}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                            {v.stats && v.stats.n > 1 ? formatEuro(v.stats.min) : ""}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {v.stats ? formatEuro(v.stats.mediane) : ""}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                            {v.stats && v.stats.n > 1 ? formatEuro(v.stats.max) : ""}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Clique sur une variante pour filtrer les prix ci-dessous.
                </p>
              </>
            ) : null}

            <div className="mb-2 mt-6 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {variante ? `Prix pour ${variante}` : "Tous les prix"} ({affichees.length})
              </h3>
              <Button size="sm" variant="outline" onClick={() => onVoirLignes(synthese.ref.id)}>
                Voir dans le tableau
              </Button>
            </div>
            <TablePrix postes={affichees} sourceById={sourceById} avecDesignation />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function fmtCoef(c: number | null | undefined): string {
  return c == null
    ? ""
    : `× ${c.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function VueFournisseurs({
  lignes,
  onOuvrir,
}: {
  lignes: SyntheseFournisseur[];
  onOuvrir: (f: SyntheseFournisseur) => void;
}) {
  return (
    <Panel
      title={`${lignes.length} fournisseur(s)`}
      description="Fournisseurs prévus par les chiffreurs dans les offres, noms harmonisés. Le coefficient compare notre prix de vente au prix d'achat de la fourniture."
      bodyClassName="p-0"
    >
      {lignes.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          Aucun fournisseur sur cette sélection. Le fournisseur n'est renseigné que sur une petite
          partie des prix.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fournisseur</TableHead>
              <TableHead className="w-32">Type</TableHead>
              <TableHead className="hidden lg:table-cell">Ce qu'on lui achète</TableHead>
              <TableHead className="w-16 text-right">Prix</TableHead>
              <TableHead className="w-14 text-right">AO</TableHead>
              <TableHead
                className="w-28 text-right"
                title="Prix de vente ÷ prix d'achat fourniture, valeur médiane"
              >
                Coef. médian
              </TableHead>
              <TableHead className="w-24 text-right">Marge</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lignes.map((l) => (
              <TableRow
                key={l.fournisseur.id}
                className="cursor-pointer hover:bg-muted/40"
                onClick={() => onOuvrir(l)}
              >
                <TableCell className="text-sm font-medium">{l.fournisseur.nom}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {l.fournisseur.type_fournisseur
                    ? (TYPE_FOURNISSEUR_LABELS[l.fournisseur.type_fournisseur] ?? "")
                    : "À classer"}
                </TableCell>
                <TableCell className="hidden max-w-[360px] lg:table-cell">
                  <p className="truncate text-xs text-muted-foreground">
                    {l.articles
                      .slice(0, 4)
                      .map((a) => a.libelle)
                      .join(" · ")}
                  </p>
                </TableCell>
                <TableCell className="text-right tabular-nums">{l.postes.length}</TableCell>
                <TableCell className="text-right tabular-nums">{l.nbSources}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {fmtCoef(l.coef?.mediane)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {l.margeMoy != null ? `${l.margeMoy.toFixed(1)} %` : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

function FicheFournisseur({
  synthese,
  onClose,
  sourceById,
  onVoirLignes,
}: {
  synthese: SyntheseFournisseur | null;
  onClose: () => void;
  sourceById: Map<string, PrixSource>;
  onVoirLignes: (id: string) => void;
}) {
  const [cle, setCle] = useState<string | null>(null);
  const affichees = useMemo(() => {
    if (!synthese) return [];
    if (!cle) return synthese.postes;
    return synthese.articles.find((a) => a.cle === cle)?.postes ?? [];
  }, [synthese, cle]);
  const aos = useMemo(
    () =>
      synthese
        ? [...new Set(synthese.postes.map((p) => p.source_id))]
            .map((id) => sourceById.get(id)?.client ?? sourceById.get(id)?.nom ?? "")
            .filter(Boolean)
        : [],
    [synthese, sourceById],
  );

  return (
    <Sheet
      open={synthese != null}
      onOpenChange={(o) => {
        if (!o) {
          setCle(null);
          onClose();
        }
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {synthese ? (
          <>
            <SheetHeader>
              <SheetTitle className="pr-6 text-base">{synthese.fournisseur.nom}</SheetTitle>
              <SheetDescription>
                {synthese.fournisseur.type_fournisseur
                  ? `${TYPE_FOURNISSEUR_LABELS[synthese.fournisseur.type_fournisseur] ?? ""} · `
                  : ""}
                {synthese.postes.length} prix dans {synthese.nbSources} AO ({aos.join(", ")})
              </SheetDescription>
            </SheetHeader>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <Kpi
                label="Prix avec achat connu"
                valeur={`${synthese.nbAvecAchat} / ${synthese.postes.length}`}
              />
              <Kpi
                label="Coefficient médian"
                valeur={fmtCoef(synthese.coef?.mediane) || "—"}
                detail="prix de vente ÷ prix d'achat"
              />
              <Kpi
                label="Marge nette moyenne"
                valeur={synthese.margeMoy != null ? `${synthese.margeMoy.toFixed(1)} %` : "—"}
              />
            </div>

            <h3 className="mb-2 mt-6 text-sm font-semibold">Par article</h3>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Article</TableHead>
                    <TableHead className="text-right">Prix</TableHead>
                    <TableHead className="text-right">Achat médian</TableHead>
                    <TableHead className="text-right">Vente médiane</TableHead>
                    <TableHead className="text-right">Coef.</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {synthese.articles.map((a) => (
                    <TableRow
                      key={a.cle}
                      className={cn(
                        "cursor-pointer hover:bg-muted/40",
                        cle === a.cle && "bg-primary/5",
                      )}
                      onClick={() => setCle(cle === a.cle ? null : a.cle)}
                    >
                      <TableCell className="max-w-[280px]">
                        <p className="line-clamp-2 text-sm">{a.libelle}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{a.postes.length}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {a.achat ? formatEuro(a.achat.mediane) : ""}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {a.vente ? formatEuro(a.vente.mediane) : ""}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtCoef(a.coef?.mediane)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Clique sur un article pour filtrer les prix ci-dessous.
            </p>

            <div className="mb-2 mt-6 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Prix ({affichees.length})</h3>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onVoirLignes(synthese.fournisseur.id)}
              >
                Voir dans le tableau
              </Button>
            </div>
            <TablePrix postes={affichees} sourceById={sourceById} avecDesignation />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

const GLOSSAIRE: Array<[string, string]> = [
  [
    "Article type",
    "Famille de prix comparables (ex. « Mât / candélabre », « Câble BT souterrain »). Chaque prix y est rangé automatiquement d'après son libellé, quel que soit l'AO ou la façon dont le chiffreur l'a écrit.",
  ],
  [
    "Variante",
    "La caractéristique qui fait varier le prix dans un article : section du câble (4x16 mm²), hauteur du mât (8 m), puissance du luminaire (60 W).",
  ],
  [
    "Prix médian",
    "Le prix du milieu : la moitié des prix sont en dessous, la moitié au-dessus. Plus fiable que la moyenne, car un prix aberrant ne le déforme pas.",
  ],
  [
    "Moitié des prix entre",
    "La fourchette où se trouvent les prix « normaux » (on écarte le quart le plus bas et le quart le plus haut). Un prix hors de cette fourchette mérite une vérification.",
  ],
  [
    "Prix d'achat",
    "Coût de la fourniture prévu par le chiffreur dans sa décomposition (catalogue ou devis fournisseur), hors main-d'œuvre.",
  ],
  [
    "Coefficient",
    "Prix de vente ÷ prix d'achat de la fourniture. × 1,50 = on vend 50 % au-dessus de l'achat ; le prix de vente inclut aussi la pose.",
  ],
  [
    "Marge nette",
    "Ce qui reste après fourniture, main-d'œuvre, matériel, frais généraux et aléas, en % du prix de vente. Connue seulement quand le chiffreur a fait une décomposition complète.",
  ],
  [
    "Fournisseur",
    "Celui que le chiffreur avait prévu dans l'offre. Les noms sont harmonisés (« VALMONT », « Valmont » → Valmont). Ce ne sont pas encore les achats réels de l'ERP.",
  ],
];

function AideLecture({
  postes,
  nbSources,
  nbRefs,
}: {
  postes: PrixPoste[];
  nbSources: number;
  nbRefs: number;
}) {
  const [ouvert, setOuvert] = useState(false);
  const pct = (n: number) => (postes.length ? Math.round((n / postes.length) * 100) : 0);
  const nbRattaches = postes.filter((p) => p.article_id).length;
  const nbAchat = postes.filter((p) => p.fourniture_ht != null).length;
  const nbMarge = postes.filter((p) => p.marge_nette_ht != null).length;
  const nbFourn = postes.filter((p) => p.fournisseur_id).length;
  const couverture: Array<[string, number]> = [
    ["rangés dans un article type", nbRattaches],
    ["avec prix d'achat", nbAchat],
    ["avec marge", nbMarge],
    ["avec fournisseur", nbFourn],
  ];
  return (
    <div className="rounded-xl border border-border/70 bg-muted/20">
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm"
      >
        <HelpCircle className="h-4 w-4 shrink-0 text-primary" />
        <span className="font-medium">Comment lire cette page</span>
        <span className="hidden truncate text-xs text-muted-foreground sm:inline">
          Les prix de vente de nos offres déposées, rangés par article pour comparer et chiffrer
          plus vite.
        </span>
        <ChevronDown
          className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", ouvert && "rotate-180")}
        />
      </button>
      {ouvert ? (
        <div className="grid gap-5 border-t border-border/60 px-3.5 py-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-semibold">D'où viennent les prix</p>
              <p className="mt-1 text-muted-foreground">
                {postes.length.toLocaleString("fr-FR")} prix unitaires repris des bordereaux (BPU,
                DPGF, DQE) de {nbSources} AO déposés, classés en {nbRefs} articles types. Ce sont
                nos prix de vente HT, tels que remis à l'acheteur.
              </p>
            </div>
            <div>
              <p className="font-semibold">Pour s'en servir</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  Chiffrer un prix : cherche l'article (« massif », « 4x16 »…), ouvre sa fiche et
                  regarde le prix médian de la bonne variante.
                </li>
                <li>
                  Contrôler une offre : un prix hors de la fourchette « moitié des prix » est à
                  justifier.
                </li>
                <li>
                  Négocier : l'onglet Fournisseurs montre, par fournisseur, le prix d'achat et le
                  coefficient appliqué.
                </li>
                <li>Exporter la sélection en CSV pour Excel avec le bouton en haut à droite.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold">Ce que la base contient vraiment</p>
              <div className="mt-2 space-y-1.5">
                {couverture.map(([label, n]) => (
                  <div key={label} className="flex items-center gap-2 text-xs">
                    <div className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-primary/70" style={{ width: `${pct(n)}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-right font-medium tabular-nums">
                      {pct(n)} %
                    </span>
                    <span className="text-muted-foreground">{label}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Le prix d'achat, la marge et le fournisseur ne sont connus que lorsque le chiffreur
                a détaillé son prix : ces indicateurs portent sur peu de lignes.
              </p>
            </div>
          </div>
          <dl className="grid gap-x-5 gap-y-2.5 text-sm sm:grid-cols-2">
            {GLOSSAIRE.map(([terme, def]) => (
              <div key={terme}>
                <dt className="font-semibold">{terme}</dt>
                <dd className="text-xs leading-relaxed text-muted-foreground">{def}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  );
}
