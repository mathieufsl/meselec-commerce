/**
 * Base de prix : parcours « question → réponse ».
 * - TrouverPrix : une barre de recherche, des suggestions d'articles types, puis une fiche réponse.
 * - FicheReponseVue : prix conseillé, fourchette, nuage de points, contrôle d'un prix,
 *   composition (achat / MO / marge), prix d'achat fournisseurs et derniers prix.
 * - Catalogue : tous les articles types par activité et famille.
 */
import { useDeferredValue, useMemo, useState } from "react";
import { ArrowRight, Info, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEuro } from "@/lib/bpuEngine";
import { cn } from "@/lib/utils";
import {
  ACTIVITE_LABELS,
  FAMILLE_LABELS,
  NIVEAU_LABELS,
  correspond,
  ficheReponse,
  motsRecherche,
  normaliserTexte,
  normaliserVariante,
  positionPrix,
  suggererArticles,
  type GroupeVariante,
  type NiveauPrix,
  type PrixPoste,
  type PrixSource,
  type SyntheseArticle,
} from "@/lib/basePrix";

export type SelectionPrix =
  { kind: "ref"; refId: string; variante: string | null } | { kind: "libre"; q: string };

export type FiltreExpert = { refId?: string; fournisseurId?: string; q?: string };

const NIVEAU_STYLE: Record<NiveauPrix, string> = {
  tres_bas: "border-sky-300 bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-100",
  bas: "border-sky-200 bg-sky-50/60 text-sky-900 dark:bg-sky-950/30 dark:text-sky-100",
  normal:
    "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100",
  haut: "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  tres_haut: "border-red-300 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
};

function euro(n: number | null | undefined, unite?: string, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const u = unite && unite !== "—" ? ` / ${unite}` : "";
  return `${formatEuro(n, digits)}${u}`;
}

function libelleSource(s: PrixSource | undefined): string {
  if (!s) return "AO inconnu";
  return s.annee ? `${s.nom} (${s.annee})` : s.nom;
}

/* ------------------------------------------------------------------ */
/* Trouver un prix                                                     */
/* ------------------------------------------------------------------ */

export function TrouverPrix({
  postes,
  sourceById,
  syntheses,
  selection,
  onSelection,
  onVoirLignes,
}: {
  postes: PrixPoste[];
  sourceById: Map<string, PrixSource>;
  syntheses: SyntheseArticle[];
  selection: SelectionPrix | null;
  onSelection: (s: SelectionPrix | null) => void;
  onVoirLignes: (f: FiltreExpert) => void;
}) {
  const [q, setQ] = useState("");
  const qDiff = useDeferredValue(q);

  const suggestions = useMemo(() => suggererArticles(qDiff, syntheses, 8), [qDiff, syntheses]);

  const index = useMemo(
    () => postes.map((p) => normaliserTexte(`${p.designation} ${p.section ?? ""}`)),
    [postes],
  );
  const libres = useMemo(() => {
    const mots = motsRecherche(qDiff);
    if (!mots.length) return [];
    return postes.filter((_, i) => correspond(index[i] ?? "", mots));
  }, [qDiff, postes, index]);

  const populaires = useMemo(
    () => [...syntheses].sort((a, b) => b.postes.length - a.postes.length).slice(0, 12),
    [syntheses],
  );

  const synSel =
    selection?.kind === "ref"
      ? (syntheses.find((s) => s.ref.id === selection.refId) ?? null)
      : null;

  function choisir(s: SelectionPrix) {
    onSelection(s);
    setQ("");
  }

  const enRecherche = q.trim().length > 0;

  return (
    <div className="space-y-5">
      <div className="relative">
        <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-14 rounded-xl pl-12 text-lg shadow-sm"
          placeholder="Quel article ? Ex. câble 4x16, massif 6 m, lanterne LED, enrobé…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const s = suggestions[0];
              if (s) choisir({ kind: "ref", refId: s.synthese.ref.id, variante: s.variante });
              else if (libres.length) choisir({ kind: "libre", q });
            }
            if (e.key === "Escape") setQ("");
          }}
          autoFocus
        />
        {enRecherche ? (
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            onClick={() => setQ("")}
            aria-label="Effacer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {enRecherche ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          {suggestions.length ? (
            <ul className="divide-y">
              {suggestions.map((s) => (
                <li key={s.synthese.ref.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
                    onClick={() =>
                      choisir({ kind: "ref", refId: s.synthese.ref.id, variante: s.variante })
                    }
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {s.synthese.ref.libelle}
                        {s.variante ? (
                          <span className="ml-2 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
                            {s.variante}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.synthese.ref.activite
                          ? (ACTIVITE_LABELS[s.synthese.ref.activite] ?? s.synthese.ref.activite)
                          : "Toutes activités"}
                        {" · "}
                        {s.synthese.postes.length} prix dans {s.synthese.nbSources} AO
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">
                        {euro(
                          (s.variante
                            ? s.synthese.variantes.find((v) => v.variante === s.variante)?.stats
                            : s.synthese.stats
                          )?.mediane,
                          s.synthese.uniteMaj,
                        )}
                      </p>
                      <p className="text-[11px] text-muted-foreground">prix médian</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              Aucun article type ne correspond à « {q} ».
            </p>
          )}
          {libres.length ? (
            <button
              type="button"
              className="flex w-full items-center gap-3 border-t bg-muted/30 px-4 py-2.5 text-left text-sm hover:bg-muted/60"
              onClick={() => choisir({ kind: "libre", q })}
            >
              <Search className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1">
                Estimer sur les{" "}
                <strong>{libres.length.toLocaleString("fr-FR")} lignes de prix</strong> dont le
                libellé contient « {q} »
              </span>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </button>
          ) : null}
        </div>
      ) : null}

      {!enRecherche && selection?.kind === "ref" && synSel ? (
        <FicheArticleType
          synthese={synSel}
          variante={selection.variante}
          onVariante={(v) => onSelection({ kind: "ref", refId: synSel.ref.id, variante: v })}
          sourceById={sourceById}
          onFermer={() => onSelection(null)}
          onVoirLignes={() => onVoirLignes({ refId: synSel.ref.id })}
        />
      ) : null}

      {!enRecherche && selection?.kind === "libre" ? (
        <FicheReponseVue
          titre={`Libellés contenant « ${selection.q} »`}
          sousTitre="Estimation sur toutes les lignes dont le libellé contient ces mots, tous articles confondus : vérifie qu'elles parlent bien de la même chose."
          postes={postes.filter((_, i) => correspond(index[i] ?? "", motsRecherche(selection.q)))}
          sourceById={sourceById}
          onFermer={() => onSelection(null)}
          onVoirLignes={() => onVoirLignes({ q: selection.q })}
        />
      ) : null}

      {!enRecherche && !selection ? (
        <div className="space-y-3">
          <p className="text-sm font-medium text-muted-foreground">
            Les articles les plus chiffrés
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {populaires.map((s) => (
              <CarteArticle
                key={s.ref.id}
                synthese={s}
                onClick={() => choisir({ kind: "ref", refId: s.ref.id, variante: null })}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CarteArticle({ synthese, onClick }: { synthese: SyntheseArticle; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{synthese.ref.libelle}</p>
        <p className="text-xs text-muted-foreground">
          {synthese.postes.length} prix · {synthese.nbSources} AO
          {synthese.variantes.length ? ` · ${synthese.variantes.length} variantes` : ""}
        </p>
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums">
        {euro(synthese.stats?.mediane, synthese.uniteMaj, 0)}
      </p>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Fiche d'un article type (avec ses variantes)                        */
/* ------------------------------------------------------------------ */

function FicheArticleType({
  synthese,
  variante,
  onVariante,
  sourceById,
  onFermer,
  onVoirLignes,
}: {
  synthese: SyntheseArticle;
  variante: string | null;
  onVariante: (v: string | null) => void;
  sourceById: Map<string, PrixSource>;
  onFermer: () => void;
  onVoirLignes: () => void;
}) {
  const postes = useMemo(
    () =>
      variante
        ? synthese.postes.filter((p) => normaliserVariante(p.article_variante) === variante)
        : synthese.postes,
    [synthese, variante],
  );
  const sousTitre = [
    synthese.ref.activite ? (ACTIVITE_LABELS[synthese.ref.activite] ?? synthese.ref.activite) : "",
    synthese.ref.famille ? (FAMILLE_LABELS[synthese.ref.famille] ?? synthese.ref.famille) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <FicheReponseVue
      titre={synthese.ref.libelle + (variante ? ` · ${variante}` : "")}
      sousTitre={sousTitre}
      postes={postes}
      sourceById={sourceById}
      onFermer={onFermer}
      onVoirLignes={onVoirLignes}
      variantes={synthese.variantes}
      variante={variante}
      onVariante={onVariante}
      uniteVariantes={synthese.uniteMaj}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Fiche réponse                                                       */
/* ------------------------------------------------------------------ */

export function FicheReponseVue({
  titre,
  sousTitre,
  postes,
  sourceById,
  onFermer,
  onVoirLignes,
  variantes,
  variante,
  onVariante,
  uniteVariantes,
}: {
  titre: string;
  sousTitre?: string;
  postes: PrixPoste[];
  sourceById: Map<string, PrixSource>;
  onFermer: () => void;
  onVoirLignes: () => void;
  variantes?: GroupeVariante[];
  variante?: string | null;
  onVariante?: (v: string | null) => void;
  uniteVariantes?: string;
}) {
  const f = useMemo(() => ficheReponse(postes, sourceById), [postes, sourceById]);
  const [saisie, setSaisie] = useState("");
  const prixSaisi = Number(saisie.replace(/\s/g, "").replace(",", "."));
  const valeurs = useMemo(() => f.comparables.map((p) => p.pu_ht ?? NaN), [f]);
  const position = saisie.trim() && prixSaisi > 0 ? positionPrix(prixSaisi, valeurs) : null;
  const autresUnites = postes.length - f.comparables.length;
  const u = f.uniteMaj;

  return (
    <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      {/* En-tête */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-tight">{titre}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {sousTitre ? `${sousTitre} · ` : ""}
            {f.comparables.length} prix en {u} dans {f.nbSources} AO
          </p>
        </div>
        <Button variant="ghost" size="sm" className="shrink-0 gap-1" onClick={onFermer}>
          <X className="h-4 w-4" /> Fermer
        </Button>
      </div>

      {/* Variantes */}
      {variantes?.length && onVariante ? (
        <div className="flex flex-wrap gap-1.5">
          <Puce actif={!variante} onClick={() => onVariante(null)}>
            Toutes
          </Puce>
          {variantes.map((v) => (
            <Puce
              key={v.variante}
              actif={variante === v.variante}
              onClick={() => onVariante(v.variante)}
            >
              {v.variante}
              <span className="ml-1.5 tabular-nums opacity-70">
                {euro(v.stats?.mediane, undefined, 0)}
              </span>
            </Puce>
          ))}
        </div>
      ) : null}
      {variantes?.length && !variante ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5" />
          Toutes variantes confondues ({uniteVariantes}) : choisis une variante pour un prix précis.
        </p>
      ) : null}

      {f.stats ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Prix conseillé */}
            <div className="space-y-3 rounded-xl border bg-background p-4 lg:col-span-2">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Prix conseillé (médiane)
                  </p>
                  <p className="text-4xl font-bold tabular-nums tracking-tight">
                    {formatEuro(f.stats.mediane)}
                    <span className="ml-1 text-lg font-medium text-muted-foreground">HT / {u}</span>
                  </p>
                </div>
                <div className="text-right text-sm">
                  <p>
                    La moitié des prix entre{" "}
                    <strong className="tabular-nums">{formatEuro(f.stats.q1)}</strong> et{" "}
                    <strong className="tabular-nums">{formatEuro(f.stats.q3)}</strong>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    du plus bas {formatEuro(f.stats.min)} au plus haut {formatEuro(f.stats.max)}
                  </p>
                </div>
              </div>
              <Distribution
                postes={f.comparables}
                sourceById={sourceById}
                marqueur={position ? prixSaisi : null}
              />
              {f.comparables.length < 4 ? (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Seulement {f.comparables.length} prix : à prendre comme une indication.
                </p>
              ) : null}
              {autresUnites > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {autresUnites} ligne(s) dans une autre unité que « {u} » ne sont pas comptées.
                </p>
              ) : null}
            </div>

            {/* Contrôle d'un prix */}
            <div className="space-y-3 rounded-xl border bg-background p-4">
              <p className="text-sm font-semibold">Ce prix est-il cohérent ?</p>
              <div className="relative">
                <Input
                  inputMode="decimal"
                  placeholder={`Ton prix, ex. ${Math.round(f.stats.mediane)}`}
                  value={saisie}
                  onChange={(e) => setSaisie(e.target.value)}
                  className="pr-16 text-base tabular-nums"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  € / {u}
                </span>
              </div>
              {position ? (
                <div className={cn("rounded-lg border p-3", NIVEAU_STYLE[position.niveau])}>
                  <p className="text-base font-semibold">{NIVEAU_LABELS[position.niveau]}</p>
                  <p className="mt-1 text-sm">
                    {Math.abs(position.ecartMediane) < 0.5
                      ? "Égal au prix médian."
                      : `${Math.abs(position.ecartMediane).toFixed(0)} % ${
                          position.ecartMediane > 0 ? "au-dessus" : "en dessous"
                        } du prix médian.`}{" "}
                    {Math.round(position.percentile)} % des prix connus sont inférieurs ou égaux.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Tape le prix que tu comptes mettre : la base te dit s'il est bas, dans la norme ou
                  haut par rapport aux {f.comparables.length} prix connus.
                </p>
              )}
            </div>
          </div>

          {/* Composition */}
          <Composition f={f} />

          {/* Fournisseurs et derniers prix */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-background">
              <p className="border-b px-4 py-2.5 text-sm font-semibold">
                Prix d'achat chez les fournisseurs
              </p>
              {f.fournisseurs.length ? (
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Fournisseur</th>
                      <th className="px-2 py-2 text-right font-medium">Achat médian</th>
                      <th className="px-4 py-2 text-right font-medium">Vendu (médiane)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.fournisseurs.slice(0, 8).map((x) => (
                      <tr key={x.nom} className="border-t">
                        <td className="px-4 py-2">
                          {x.nom}
                          <span className="ml-1 text-xs text-muted-foreground">({x.n})</span>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {euro(x.achat?.mediane)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {euro(x.vente?.mediane)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  Aucun fournisseur n'est indiqué sur ces prix.
                </p>
              )}
            </div>

            <div className="rounded-xl border bg-background">
              <div className="flex items-center justify-between border-b px-4 py-2">
                <p className="text-sm font-semibold">Derniers prix chiffrés</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={onVoirLignes}
                >
                  Voir les {postes.length} lignes <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              <ul className="divide-y">
                {f.recents.map((p) => (
                  <li key={p.id} className="flex items-start gap-3 px-4 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate" title={p.designation}>
                        {p.designation}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {libelleSource(sourceById.get(p.source_id))}
                      </p>
                    </div>
                    <p className="shrink-0 font-medium tabular-nums">{formatEuro(p.pu_ht)}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Aucun prix exploitable pour cette sélection.
        </p>
      )}
    </div>
  );
}

function Puce({
  actif,
  onClick,
  children,
}: {
  actif: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        actif
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:border-primary/40 hover:bg-primary/5",
      )}
    >
      {children}
    </button>
  );
}

function Composition({ f }: { f: ReturnType<typeof ficheReponse> }) {
  const u = f.uniteMaj;
  const items: Array<{ label: string; valeur: string; detail: string }> = [];
  if (f.fourniture)
    items.push({
      label: "Achat fourniture",
      valeur: euro(f.fourniture.mediane, u),
      detail: `médiane sur ${f.fourniture.n} prix`,
    });
  if (f.heures)
    items.push({
      label: "Temps de pose",
      valeur: `${f.heures.mediane.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} h / ${u}`,
      detail: f.mo ? `soit ${euro(f.mo.mediane)} de main-d'œuvre` : `sur ${f.heures.n} prix`,
    });
  else if (f.mo)
    items.push({
      label: "Main-d'œuvre",
      valeur: euro(f.mo.mediane, u),
      detail: `médiane sur ${f.mo.n} prix`,
    });
  if (f.coef)
    items.push({
      label: "Coefficient de vente",
      valeur: `× ${f.coef.mediane.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`,
      detail: `prix de vente ÷ achat, sur ${f.coef.n} prix`,
    });
  if (f.margeMoy != null)
    items.push({
      label: "Marge nette",
      valeur: `${f.margeMoy.toFixed(1)} %`,
      detail: `moyenne sur ${f.nbMarges} prix`,
    });
  if (!items.length)
    return (
      <p className="text-xs text-muted-foreground">
        Pas de détail achat / main-d'œuvre pour ces prix : seul le prix de vente est connu.
      </p>
    );
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">Comment se compose le prix</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="rounded-xl border bg-background px-3.5 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {it.label}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{it.valeur}</p>
            <p className="text-xs text-muted-foreground">{it.detail}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Nuage de points des prix                                            */
/* ------------------------------------------------------------------ */

function Distribution({
  postes,
  sourceById,
  marqueur,
}: {
  postes: PrixPoste[];
  sourceById: Map<string, PrixSource>;
  marqueur: number | null;
}) {
  const vals = postes.map((p) => p.pu_ht ?? 0).sort((a, b) => a - b);
  if (vals.length < 2) return null;
  const q = (t: number) => {
    const pos = (vals.length - 1) * t;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return (vals[lo] ?? 0) + ((vals[hi] ?? 0) - (vals[lo] ?? 0)) * (pos - lo);
  };
  const q1 = q(0.25);
  const q3 = q(0.75);
  const med = q(0.5);
  const iqr = Math.max(q3 - q1, med * 0.1);
  const min = Math.max(vals[0] ?? 0, q1 - 2.5 * iqr);
  let max = Math.min(vals[vals.length - 1] ?? 0, q3 + 2.5 * iqr);
  if (marqueur != null) max = Math.max(max, Math.min(marqueur, q3 + 4 * iqr));
  const lo = Math.min(min, marqueur ?? min);
  const span = max - lo || 1;
  const W = 600;
  const H = 64;
  const pad = 10;
  const x = (v: number) => pad + ((Math.min(Math.max(v, lo), max) - lo) / span) * (W - 2 * pad);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="h-auto w-full" role="img">
        <title>Répartition des prix connus</title>
        <line x1={pad} x2={W - pad} y1={H / 2} y2={H / 2} className="stroke-border" />
        <rect
          x={x(q1)}
          y={8}
          width={Math.max(x(q3) - x(q1), 2)}
          height={H - 16}
          rx={4}
          className="fill-primary/10"
        />
        <line
          x1={x(med)}
          x2={x(med)}
          y1={4}
          y2={H - 4}
          className="stroke-primary"
          strokeWidth={2}
        />
        {postes.map((p, i) => {
          const v = p.pu_ht ?? 0;
          const hors = v < lo || v > max;
          const jitter = ((i * 37) % 11) - 5;
          return (
            <circle
              key={p.id}
              cx={x(v)}
              cy={H / 2 + jitter * 2.2}
              r={hors ? 3.5 : 3}
              className={hors ? "fill-none stroke-muted-foreground" : "fill-foreground/50"}
            >
              <title>
                {`${formatEuro(v)} · ${libelleSource(sourceById.get(p.source_id))}\n${p.designation}`}
              </title>
            </circle>
          );
        })}
        {marqueur != null ? (
          <g>
            <line
              x1={x(marqueur)}
              x2={x(marqueur)}
              y1={0}
              y2={H}
              className="stroke-amber-500"
              strokeWidth={2.5}
              strokeDasharray="4 3"
            />
          </g>
        ) : null}
        <text x={pad} y={H + 13} className="fill-muted-foreground text-[11px]">
          {formatEuro(lo, 0)}
        </text>
        <text x={x(med)} y={H + 13} textAnchor="middle" className="fill-primary text-[11px]">
          médiane
        </text>
        <text x={W - pad} y={H + 13} textAnchor="end" className="fill-muted-foreground text-[11px]">
          {formatEuro(max, 0)}
        </text>
      </svg>
      <p className="text-[11px] text-muted-foreground">
        Un point par prix chiffré (survole pour voir l'AO). Zone bleue : la moitié centrale des
        prix. Trait bleu : la médiane.
        {marqueur != null ? " Trait orange pointillé : ton prix." : ""}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

const ORDRE_ACTIVITES = ["ep", "illuminations", "vrd", "cfo", ""];

export function Catalogue({
  syntheses,
  onChoisir,
}: {
  syntheses: SyntheseArticle[];
  onChoisir: (refId: string) => void;
}) {
  const [filtre, setFiltre] = useState("");
  const mots = motsRecherche(filtre);
  const visibles = syntheses.filter(
    (s) => !mots.length || correspond(normaliserTexte(s.ref.libelle + " " + s.ref.code), mots),
  );
  const groupes = ORDRE_ACTIVITES.map((a) => ({
    activite: a,
    items: visibles.filter((s) => (s.ref.activite ?? "") === a),
  })).filter((g) => g.items.length);

  return (
    <div className="space-y-5">
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Filtrer le catalogue…"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
        />
      </div>
      {groupes.map((g) => {
        const parFamille = new Map<string, SyntheseArticle[]>();
        for (const s of g.items) {
          const k = s.ref.famille ?? "";
          const arr = parFamille.get(k);
          if (arr) arr.push(s);
          else parFamille.set(k, [s]);
        }
        return (
          <section key={g.activite || "autres"} className="space-y-3">
            <h3 className="text-base font-semibold">
              {g.activite ? (ACTIVITE_LABELS[g.activite] ?? g.activite) : "Toutes activités"}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {g.items.length} articles
              </span>
            </h3>
            {[...parFamille.entries()]
              .sort((a, b) =>
                (FAMILLE_LABELS[a[0]] ?? a[0]).localeCompare(FAMILLE_LABELS[b[0]] ?? b[0], "fr"),
              )
              .map(([fam, items]) => (
                <div key={fam} className="space-y-1.5">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {fam ? (FAMILLE_LABELS[fam] ?? fam) : "Divers"}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {items
                      .sort((a, b) => b.postes.length - a.postes.length)
                      .map((s) => (
                        <CarteArticle
                          key={s.ref.id}
                          synthese={s}
                          onClick={() => onChoisir(s.ref.id)}
                        />
                      ))}
                  </div>
                </div>
              ))}
          </section>
        );
      })}
      {!groupes.length ? (
        <p className="text-sm text-muted-foreground">Aucun article ne correspond.</p>
      ) : null}
    </div>
  );
}
