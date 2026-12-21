import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { uid } from "@/finance/lib/format";
import { fmtJourCourt } from "@/finance/lib/treso/dates";
import {
  CATEGORIES_ENTREE,
  CATEGORIES_SORTIE,
  CATEGORY_BY_ID,
  SOURCE_LABEL,
  STATUT_OPACITY,
  type FluxCategorie,
  type TresoFlux,
  type TresoFluxManuel,
} from "@/finance/lib/treso/types";

type SortKey = "date" | "montant" | "libelle" | "categorie";

const selectClass = "h-8 rounded-md border border-input bg-background px-2 text-xs";

export function FluxTable({
  flux,
  today,
  societes,
  defaultSociete,
  onOpen,
  onQuickAdd,
}: {
  flux: TresoFlux[];
  today: string;
  societes: string[];
  defaultSociete: string;
  onOpen: (f: TresoFlux) => void;
  onQuickAdd: (m: TresoFluxManuel) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: 1 });
  const [q, setQ] = useState("");
  const [sens, setSens] = useState<"" | "entree" | "sortie">("");
  const [cat, setCat] = useState<"" | FluxCategorie>("");
  const [periode, setPeriode] = useState<"futur" | "tout" | "passe">("futur");
  const [limit, setLimit] = useState(200);

  const [draft, setDraft] = useState({
    date: today,
    sens: "sortie" as "entree" | "sortie",
    categorie: "fournisseurs" as FluxCategorie,
    libelle: "",
    montantHt: "",
    tauxTva: 0.2,
    societeCode: defaultSociete,
  });

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = flux.filter(
      (f) =>
        (!sens || f.sens === sens) &&
        (!cat || f.categorie === cat) &&
        (periode === "tout" || (periode === "futur" ? f.date >= today : f.date < today)) &&
        (!needle ||
          f.libelle.toLowerCase().includes(needle) ||
          (f.chantier ?? "").toLowerCase().includes(needle) ||
          (f.tiers ?? "").toLowerCase().includes(needle)),
    );
    const k = sort.key;
    list.sort((a, b) => {
      let c = 0;
      if (k === "date") c = a.date.localeCompare(b.date);
      else if (k === "montant")
        c =
          (a.sens === "entree" ? a.montant : -a.montant) -
          (b.sens === "entree" ? b.montant : -b.montant);
      else if (k === "libelle") c = a.libelle.localeCompare(b.libelle, "fr");
      else c = a.categorie.localeCompare(b.categorie);
      return c * sort.dir;
    });
    return list;
  }, [flux, q, sens, cat, periode, sort, today]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (s, f) => {
          if (f.sens === "entree") s.in += f.montant;
          else s.out += f.montant;
          return s;
        },
        { in: 0, out: 0 },
      ),
    [rows],
  );

  const th = (key: SortKey, label: string, className?: string) => (
    <th className={cn("px-2 py-2 font-medium", className)}>
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-foreground"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))}
      >
        {label}
        {sort.key === key ? (
          sort.dir === 1 ? (
            <ArrowUp className="h-3 w-3" />
          ) : (
            <ArrowDown className="h-3 w-3" />
          )
        ) : null}
      </button>
    </th>
  );

  const submitDraft = () => {
    const ht = Number(String(draft.montantHt).replace(",", "."));
    if (!draft.libelle.trim() || !(ht > 0)) return;
    onQuickAdd({
      id: uid(),
      societeCode: draft.societeCode,
      sens: draft.sens,
      categorie: draft.categorie,
      libelle: draft.libelle.trim(),
      montantHt: ht,
      tauxTva: draft.tauxTva,
      date: draft.date,
      recurrence: "ponctuel",
      statut: "certain",
    });
    setDraft((d) => ({ ...d, libelle: "", montantHt: "" }));
  };

  const cats = draft.sens === "entree" ? CATEGORIES_ENTREE : CATEGORIES_SORTIE;
  const multiSociete = societes.length > 1;
  const stickyAmt = "sticky right-0 z-[1] bg-card shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)]";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          className="h-8 min-w-[10rem] flex-1 text-xs sm:max-w-xs"
          placeholder="Rechercher libellé, tiers, chantier…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className={selectClass}
          value={periode}
          onChange={(e) => setPeriode(e.target.value as typeof periode)}
        >
          <option value="futur">À venir</option>
          <option value="passe">Réalisé</option>
          <option value="tout">Tout</option>
        </select>
        <select
          className={selectClass}
          value={sens}
          onChange={(e) => setSens(e.target.value as typeof sens)}
        >
          <option value="">Entrées & sorties</option>
          <option value="entree">Entrées</option>
          <option value="sortie">Sorties</option>
        </select>
        <select
          className={selectClass}
          value={cat}
          onChange={(e) => setCat(e.target.value as typeof cat)}
        >
          <option value="">Toutes catégories</option>
          {[...CATEGORIES_ENTREE, ...CATEGORIES_SORTIE].map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {rows.length} flux ·{" "}
          <span className="text-success">+{Math.round(totals.in).toLocaleString("fr-FR")} €</span> ·{" "}
          <span className="text-error">−{Math.round(totals.out).toLocaleString("fr-FR")} €</span>
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border/70 bg-card">
        <table className={cn("w-full text-xs", multiSociete ? "min-w-[820px]" : "min-w-[720px]")}>
          <thead className="bg-muted/50 text-left text-muted-foreground">
            <tr>
              {th("date", "Date", "w-24")}
              {multiSociete ? <th className="w-20 px-2 py-2 font-medium">Entité</th> : null}
              {th("categorie", "Catégorie", "w-36")}
              {th("libelle", "Libellé")}
              <th className="hidden w-28 px-2 py-2 font-medium lg:table-cell">Source</th>
              {th("montant", "Montant TTC", cn("w-28 text-right", stickyAmt, "bg-muted/50"))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            <tr className="bg-primary/[0.03]">
              <td className="px-2 py-1.5">
                <Input
                  type="date"
                  className="h-8 px-1.5 text-xs"
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </td>
              {multiSociete ? (
                <td className="px-2 py-1.5">
                  <select
                    className={cn(selectClass, "w-full")}
                    value={draft.societeCode}
                    onChange={(e) => setDraft({ ...draft, societeCode: e.target.value })}
                  >
                    {societes.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </td>
              ) : null}
              <td className="px-2 py-1.5">
                <div className="flex gap-1">
                  <select
                    className={cn(selectClass, "w-14")}
                    value={draft.sens}
                    onChange={(e) => {
                      const s = e.target.value as "entree" | "sortie";
                      setDraft({
                        ...draft,
                        sens: s,
                        categorie: s === "entree" ? "prive" : "fournisseurs",
                      });
                    }}
                  >
                    <option value="entree">↑</option>
                    <option value="sortie">↓</option>
                  </select>
                  <select
                    className={cn(selectClass, "min-w-0 flex-1")}
                    value={draft.categorie}
                    onChange={(e) =>
                      setDraft({ ...draft, categorie: e.target.value as FluxCategorie })
                    }
                  >
                    {cats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </td>
              <td className="px-2 py-1.5">
                <Input
                  className="h-8 text-xs"
                  placeholder="Saisie rapide : libellé…"
                  value={draft.libelle}
                  onChange={(e) => setDraft({ ...draft, libelle: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && submitDraft()}
                />
              </td>
              <td className="hidden px-2 py-1.5 lg:table-cell">
                <select
                  className={cn(selectClass, "w-full")}
                  value={draft.tauxTva}
                  onChange={(e) => setDraft({ ...draft, tauxTva: Number(e.target.value) })}
                  aria-label="TVA"
                >
                  <option value={0.2}>TVA 20 %</option>
                  <option value={0.1}>TVA 10 %</option>
                  <option value={0.055}>TVA 5,5 %</option>
                  <option value={0}>TVA 0 %</option>
                </select>
              </td>
              <td className={cn("px-2 py-1.5", stickyAmt, "bg-primary/[0.03]")}>
                <div className="flex gap-1">
                  <select
                    className={cn(selectClass, "w-[4.5rem] lg:hidden")}
                    value={draft.tauxTva}
                    onChange={(e) => setDraft({ ...draft, tauxTva: Number(e.target.value) })}
                    aria-label="TVA"
                  >
                    <option value={0.2}>20 %</option>
                    <option value={0.1}>10 %</option>
                    <option value={0.055}>5,5 %</option>
                    <option value={0}>0 %</option>
                  </select>
                  <Input
                    className="h-8 min-w-0 flex-1 text-right text-xs tabular-nums"
                    placeholder="HT €"
                    inputMode="decimal"
                    value={draft.montantHt}
                    onChange={(e) => setDraft({ ...draft, montantHt: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && submitDraft()}
                  />
                  <Button
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    onClick={submitDraft}
                    aria-label="Ajouter"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </td>
            </tr>
            {rows.slice(0, limit).map((f) => (
              <tr
                key={f.id}
                className="group cursor-pointer hover:bg-muted/40"
                onClick={() => onOpen(f)}
              >
                <td className="px-2 py-1.5 tabular-nums">
                  {fmtJourCourt(f.date)}
                  {f.date !== f.dateOrigine ? (
                    <span className="ml-1 text-primary" title="Date ajustée">
                      •
                    </span>
                  ) : null}
                </td>
                {multiSociete ? (
                  <td className="px-2 py-1.5 text-muted-foreground">{f.societeCode}</td>
                ) : null}
                <td className="px-2 py-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        background: CATEGORY_BY_ID[f.categorie]?.color,
                        opacity: STATUT_OPACITY[f.statut],
                      }}
                    />
                    <span className="truncate">{CATEGORY_BY_ID[f.categorie]?.label}</span>
                  </span>
                </td>
                <td className="max-w-0 truncate px-2 py-1.5">
                  {f.libelle}
                  {f.affacture ? (
                    <span className="ml-1.5 rounded bg-[#7c3aed]/15 px-1 text-[10px] text-[#7c3aed]">
                      affacturée
                    </span>
                  ) : null}
                  {f.chantier ? (
                    <span className="ml-1.5 text-muted-foreground">· {f.chantier}</span>
                  ) : null}
                </td>
                <td className="hidden truncate px-2 py-1.5 text-muted-foreground lg:table-cell">
                  {SOURCE_LABEL[f.source]}
                </td>
                <td
                  className={cn(
                    "px-2 py-1.5 text-right font-semibold tabular-nums group-hover:bg-muted/40",
                    stickyAmt,
                    f.sens === "entree" ? "text-success" : "text-error",
                  )}
                >
                  {f.sens === "entree" ? "+" : "−"}
                  {f.montant.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > limit ? (
          <div className="border-t border-border/60 p-2 text-center">
            <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + 300)}>
              Afficher plus ({rows.length - limit} restants)
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
