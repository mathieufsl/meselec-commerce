import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowUpAZ,
  ExternalLink,
  Filter,
  FolderOpen,
  Paperclip,
} from "lucide-react";
import { StatusBadge } from "@/components/commerce/AppShell";
import { AoSecteurBadges } from "@/components/commerce/CommerceSecteurKpiBar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useResizableColumns } from "@/hooks/useResizableColumns";
import { useSaveAoSuivi, type AoSuiviPatch } from "@/hooks/useSaveAoSuivi";
import { aoAnnonceUrl } from "@/lib/aoAnnonceUrl";
import {
  chiffreurAAttribuer,
  formatDateLimite,
  formatHeureLimite,
  sharepointFolderName,
  visiteLabel,
} from "@/lib/aoSuivi";
import { daysUntil, formatEuro } from "@/lib/bpuEngine";
import {
  AO_STATUT_LABELS,
  AO_VISITE_LABELS,
  type AoVisiteStatut,
  type AppelOffre,
} from "@/lib/commerceTypes";
import { cleanDisplaySeparators } from "@/lib/displayText";
import {
  aoSuiviOptions,
  type AoSuiviColKey,
  type AoSuiviColumnFilters,
  type AoSuiviSort,
} from "@/lib/aoSuiviFilters";
import { cn } from "@/lib/utils";

export type { AoSuiviPatch };

type ColKey = AoSuiviColKey;

const COLUMNS: Array<{ key: ColKey; label: string; width: number; align?: "right" }> = [
  { key: "date", label: "Date limite", width: 145 },
  { key: "dossier", label: "Dossier SharePoint", width: 165 },
  { key: "statut", label: "Statut", width: 115 },
  { key: "titre", label: "Titre de l'AO", width: 330 },
  { key: "acheteur", label: "Acheteur / lieu", width: 190 },
  { key: "lots", label: "Lot(s) pour nous", width: 230 },
  { key: "chiffreur", label: "Chiffreur", width: 130 },
  { key: "visite", label: "Visite", width: 190 },
  { key: "certifs", label: "Certifs / qualifs exigées", width: 230 },
  { key: "montant", label: "Montant", width: 120, align: "right" },
];

const DEFAULT_WIDTHS = Object.fromEntries(COLUMNS.map((c) => [c.key, c.width])) as Record<
  ColKey,
  number
>;

const STICKY_FIRST_COL =
  "sticky left-0 z-[5] bg-card after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border";

const CELL = "border-r border-border/60 px-2 py-1.5 align-top";
const EDITABLE = "cursor-text hover:ring-1 hover:ring-inset hover:ring-primary/40";

const VISITE_CELL_CLASS: Record<AoVisiteStatut, string> = {
  obligatoire: "bg-orange-500/15 text-orange-900 dark:text-orange-200",
  faite: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200",
  libre: "bg-emerald-500/10",
  aucune: "bg-emerald-500/10",
};

const ALERT_CELL = "bg-red-500/20 font-medium text-red-800 dark:text-red-200";

export function AoSuiviTable({
  aos,
  allAos,
  filters,
  sort,
  onFiltersChange,
  onSortChange,
  docCounts,
  canEdit,
  showStatut,
}: {
  /** Lignes affichées (filtres de colonnes et tri déjà appliqués). */
  aos: AppelOffre[];
  /** Lignes avant filtres de colonnes, pour proposer les valeurs de chaque filtre. */
  allAos: AppelOffre[];
  filters: AoSuiviColumnFilters;
  sort: AoSuiviSort;
  onFiltersChange: (filters: AoSuiviColumnFilters) => void;
  onSortChange: (sort: AoSuiviSort) => void;
  docCounts: Record<string, number>;
  canEdit: boolean;
  showStatut: boolean;
}) {
  const { widths, startResize, resetColumn } = useResizableColumns(
    "ao-suivi:col-widths",
    DEFAULT_WIDTHS,
  );
  const columns = showStatut ? COLUMNS : COLUMNS.filter((c) => c.key !== "statut");
  const totalWidth = columns.reduce((s, c) => s + widths[c.key], 0);

  const chiffreurSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const ao of allAos) {
      const c = ao.chiffreur?.trim();
      // « INEO ? » propose « INEO » : le point d'interrogation est une hésitation.
      const clean = c
        ?.replace(/\s*\?\s*/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (clean && !/^[àa] attribuer$/i.test(clean)) set.add(clean);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }, [allAos]);

  // Enregistrement vérifié : n'écrase pas une valeur modifiée entre-temps par un autre.
  const save = useSaveAoSuivi();

  return (
    <table
      className="table-fixed border-collapse text-[13px]"
      style={{ width: totalWidth, minWidth: "100%" }}
    >
      <colgroup>
        {columns.map((col) => (
          <col key={col.key} style={{ width: widths[col.key] }} />
        ))}
        <col />
      </colgroup>
      <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_hsl(var(--border))]">
        <tr className="text-xs text-muted-foreground">
          {columns.map((col, i) => (
            <th
              key={col.key}
              className={cn(
                "relative border-r border-border/60 px-2 py-1.5 font-semibold",
                i === 0 && STICKY_FIRST_COL,
              )}
            >
              <ColumnHeader
                col={col}
                allAos={allAos}
                filters={filters}
                sort={sort}
                onFiltersChange={onFiltersChange}
                onSortChange={onSortChange}
              />
              <span
                role="separator"
                aria-orientation="vertical"
                title="Glisser pour redimensionner · double-clic pour réinitialiser"
                className="absolute right-0 top-0 z-10 h-full w-2 cursor-col-resize touch-none select-none hover:bg-primary/30"
                onPointerDown={(e) => startResize(col.key, e)}
                onDoubleClick={() => resetColumn(col.key)}
              />
            </th>
          ))}
          <th />
        </tr>
      </thead>
      <tbody>
        {aos.map((ao) => (
          <AoSuiviRow
            key={ao.id}
            ao={ao}
            docCount={docCounts[ao.id]}
            canEdit={canEdit}
            showStatut={showStatut}
            chiffreurSuggestions={chiffreurSuggestions}
            save={(patch) => save(ao, patch)}
          />
        ))}
      </tbody>
    </table>
  );
}

function AoSuiviRow({
  ao,
  docCount,
  canEdit,
  showStatut,
  chiffreurSuggestions,
  save,
}: {
  ao: AppelOffre;
  docCount: number | undefined;
  canEdit: boolean;
  showStatut: boolean;
  chiffreurSuggestions: string[];
  save: (patch: AoSuiviPatch) => Promise<void>;
}) {
  const days = daysUntil(ao.date_limite_depot);
  const urgent = days != null && days <= 7 && !["gagne", "perdu", "abandonne"].includes(ao.statut);
  const donneur = ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "";
  const annonceUrl = aoAnnonceUrl(ao);
  const folder = sharepointFolderName(ao.sharepoint_url);
  const titre = cleanDisplaySeparators(ao.titre);

  return (
    <tr className="group border-b transition-colors hover:bg-muted/40">
      {/* Date limite */}
      <DateCell ao={ao} canEdit={canEdit} urgent={urgent} save={save} />

      {/* Dossier SharePoint */}
      <td className={cn(CELL, "overflow-hidden")}>
        {ao.sharepoint_url ? (
          <a
            href={ao.sharepoint_url}
            target="_blank"
            rel="noreferrer"
            title="Ouvrir le dossier SharePoint"
            className="flex max-w-full items-center gap-1 font-medium text-primary hover:underline"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate" title={folder ?? undefined}>
              {folder ?? "Dossier"}
            </span>
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {docCount ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <Paperclip className="h-3 w-3" />
            {docCount} doc{docCount > 1 ? "s" : ""}
          </p>
        ) : null}
      </td>

      {showStatut ? (
        <td className={CELL}>
          <StatusBadge statut={ao.statut} labels={AO_STATUT_LABELS} />
        </td>
      ) : null}

      {/* Titre */}
      <td className={CELL}>
        <Link
          to="/commerce/appels-offres/$aoId"
          params={{ aoId: ao.id }}
          title={titre}
          className="line-clamp-3 font-medium leading-snug hover:text-primary hover:underline"
        >
          {titre}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
          {annonceUrl ? (
            <a
              href={annonceUrl}
              target="_blank"
              rel="noreferrer"
              title="Ouvrir l'annonce du marché"
              className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-primary hover:underline"
            >
              {ao.reference}
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className="text-muted-foreground">{ao.reference}</span>
          )}
          <AoSecteurBadges secteurs={(ao.ao_secteurs ?? []).map((s) => s.secteur)} />
        </div>
      </td>

      {/* Acheteur / lieu */}
      <td className={cn(CELL, "break-words")}>
        <p className="font-medium leading-snug">{donneur}</p>
        {ao.lieu ? <p className="text-xs text-muted-foreground">({ao.lieu})</p> : null}
      </td>

      <TextCell
        value={ao.lots_pour_nous}
        canEdit={canEdit}
        multiline
        placeholder="À préciser"
        onCommit={(v) => save({ lots_pour_nous: v })}
      />

      <TextCell
        value={ao.chiffreur}
        canEdit={canEdit}
        placeholder={chiffreurAAttribuer(ao) ? "À attribuer" : ""}
        className={cn(chiffreurAAttribuer(ao) ? ALERT_CELL : "bg-amber-500/10")}
        suggestions={chiffreurSuggestions}
        onCommit={(v) => save({ chiffreur: v })}
      />

      <VisiteCell ao={ao} canEdit={canEdit} save={save} />

      <TextCell
        value={ao.certifs_exigees}
        canEdit={canEdit}
        multiline
        placeholder="Non vérifié"
        className={ao.certifs_alerte ? ALERT_CELL : undefined}
        prefix={
          ao.certifs_alerte ? (
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          ) : null
        }
        action={
          canEdit ? (
            <button
              type="button"
              title={ao.certifs_alerte ? "Retirer l'alerte" : "Signaler une certif manquante"}
              className={cn(
                "absolute right-1 top-1 rounded p-0.5 opacity-0 transition-opacity hover:bg-red-500/20 group-hover:opacity-100",
                ao.certifs_alerte && "opacity-100",
              )}
              onClick={(e) => {
                e.stopPropagation();
                void save({ certifs_alerte: !ao.certifs_alerte });
              }}
            >
              <AlertTriangle
                className={cn(
                  "h-3.5 w-3.5",
                  ao.certifs_alerte ? "text-red-600" : "text-muted-foreground",
                )}
              />
            </button>
          ) : null
        }
        onCommit={(v) => save({ certifs_exigees: v })}
      />

      <td className={cn(CELL, "text-right font-medium tabular-nums")}>
        {formatEuro(ao.montant_estime, 0)}
      </td>
      <td />
    </tr>
  );
}

/** Cellule texte modifiable au clic, comme dans un tableur (Entrée valide, Échap annule). */
function TextCell({
  value,
  canEdit,
  multiline,
  placeholder,
  className,
  suggestions,
  prefix,
  action,
  onCommit,
}: {
  value: string | null | undefined;
  canEdit: boolean;
  multiline?: boolean;
  placeholder?: string;
  className?: string | undefined;
  /** Liste déroulante de valeurs proposées (toutes à l'ouverture, filtrées en tapant). */
  suggestions?: string[];
  prefix?: ReactNode;
  action?: ReactNode;
  onCommit: (value: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const editing = draft !== null;

  const q = (draft ?? "").trim().toLocaleLowerCase("fr");
  const options =
    suggestions && editing
      ? typed && q
        ? suggestions.filter((o) => o.toLocaleLowerCase("fr").includes(q))
        : suggestions
      : [];

  function commit(override?: string) {
    if (draft === null) return;
    const next = (override ?? draft).trim();
    setDraft(null);
    setTyped(false);
    setActive(-1);
    if (next !== (value ?? "").trim()) void onCommit(next === "" ? null : next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) {
    if (options.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + delta + options.length) % options.length);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commit(active >= 0 ? options[active] : undefined);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDraft(null);
    }
  }

  return (
    <td
      className={cn(CELL, "relative break-words", canEdit && !editing && EDITABLE, className)}
      onClick={() => {
        if (canEdit && !editing) setDraft(value ?? "");
      }}
    >
      {editing ? (
        multiline ? (
          <Textarea
            autoFocus
            value={draft}
            rows={Math.max(2, draft.split("\n").length)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit()}
            onKeyDown={onKeyDown}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-0 resize-y bg-background px-1.5 py-1 text-sm text-foreground"
          />
        ) : (
          <>
            <Input
              autoFocus
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setTyped(true);
                setActive(-1);
              }}
              onBlur={() => commit()}
              onKeyDown={onKeyDown}
              onFocus={(e) => e.currentTarget.select()}
              className="h-7 bg-background px-1.5 text-sm text-foreground"
            />
            {options.length > 0 ? (
              <ul
                role="listbox"
                className="absolute left-1 right-1 top-[calc(100%-0.25rem)] z-30 max-h-56 overflow-y-auto rounded-md border bg-popover py-1 text-sm text-popover-foreground shadow-lg"
              >
                {options.map((o, i) => (
                  <li
                    key={o}
                    role="option"
                    aria-selected={i === active}
                    // mousedown avant le blur du champ, sinon le clic serait perdu
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commit(o);
                    }}
                    onMouseEnter={() => setActive(i)}
                    className={cn(
                      "cursor-pointer px-2 py-1.5 leading-snug",
                      i === active && "bg-accent text-accent-foreground",
                      o === (value ?? "").trim() && "font-semibold",
                    )}
                  >
                    {o}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )
      ) : (
        <div className="min-h-5 whitespace-pre-wrap pr-4 leading-snug">
          {prefix}
          {value ? value : <span className="italic opacity-60">{placeholder}</span>}
        </div>
      )}
      {!editing ? action : null}
    </td>
  );
}

function DateCell({
  ao,
  canEdit,
  urgent,
  save,
}: {
  ao: AppelOffre;
  canEdit: boolean;
  urgent: boolean;
  save: (patch: AoSuiviPatch) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [heure, setHeure] = useState("");

  const content = (
    <div className={cn("leading-snug tabular-nums", urgent && "text-[var(--color-accent)]")}>
      <p className="whitespace-nowrap font-semibold">
        {formatDateLimite(ao.date_limite_depot) || "Sans date"}
      </p>
      {ao.heure_limite_depot ? (
        <p className="text-xs font-medium">{formatHeureLimite(ao.heure_limite_depot)}</p>
      ) : null}
    </div>
  );

  if (!canEdit) return <td className={cn(CELL, STICKY_FIRST_COL)}>{content}</td>;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setDate(ao.date_limite_depot?.slice(0, 10) ?? "");
          setHeure(ao.heure_limite_depot?.slice(0, 5) ?? "");
        }
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>
        <td
          className={cn(
            CELL,
            STICKY_FIRST_COL,
            EDITABLE,
            "transition-colors group-hover:bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))]",
          )}
        >
          {content}
        </td>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[19rem] space-y-3">
        <p className="text-sm font-medium">Date limite de remise</p>
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Date</span>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 w-full min-w-0"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Heure</span>
            <Input
              type="time"
              value={heure}
              onChange={(e) => setHeure(e.target.value)}
              className="h-9 w-full min-w-0"
            />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Annuler
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setOpen(false);
              void save({
                date_limite_depot: date || null,
                heure_limite_depot: heure ? `${heure}:00` : null,
              });
            }}
          >
            Enregistrer
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const VISITE_OPTIONS: Array<AoVisiteStatut | null> = [
  null,
  "aucune",
  "libre",
  "obligatoire",
  "faite",
];

function VisiteCell({
  ao,
  canEdit,
  save,
}: {
  ao: AppelOffre;
  canEdit: boolean;
  save: (patch: AoSuiviPatch) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [statut, setStatut] = useState<AoVisiteStatut | null>(null);
  const [note, setNote] = useState("");
  const cellClass = ao.visite_statut ? VISITE_CELL_CLASS[ao.visite_statut] : undefined;

  const content = (
    <div className="whitespace-pre-wrap break-words leading-snug">
      <span className={cn("font-semibold", !ao.visite_statut && "font-normal italic opacity-60")}>
        {ao.visite_statut ? visiteLabel(ao.visite_statut).toUpperCase() : "Non vérifié"}
      </span>
      {ao.visite_note ? <span> – {ao.visite_note}</span> : null}
    </div>
  );

  if (!canEdit) return <td className={cn(CELL, cellClass)}>{content}</td>;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setStatut(ao.visite_statut ?? null);
          setNote(ao.visite_note ?? "");
        }
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>
        <td className={cn(CELL, EDITABLE, cellClass)}>{content}</td>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3">
        <p className="text-sm font-medium">Visite</p>
        <div className="flex flex-wrap gap-1.5">
          {VISITE_OPTIONS.map((opt) => (
            <Button
              key={opt ?? "nv"}
              size="sm"
              variant={statut === opt ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              onClick={() => setStatut(opt)}
            >
              {opt ? AO_VISITE_LABELS[opt] : "Non vérifié"}
            </Button>
          ))}
        </div>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Date, contact pour le RDV, attestation…"
          rows={3}
          className="text-sm"
        />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Annuler
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setOpen(false);
              void save({ visite_statut: statut, visite_note: note.trim() || null });
            }}
          >
            Enregistrer
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** En-tête de colonne avec flèche de filtre et de tri, comme dans un tableur. */
function ColumnHeader({
  col,
  allAos,
  filters,
  sort,
  onFiltersChange,
  onSortChange,
}: {
  col: { key: ColKey; label: string; align?: "right" };
  allAos: AppelOffre[];
  filters: AoSuiviColumnFilters;
  sort: AoSuiviSort;
  onFiltersChange: (filters: AoSuiviColumnFilters) => void;
  onSortChange: (sort: AoSuiviSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const selected = filters[col.key];
  const sorted = sort?.key === col.key ? sort.dir : null;
  const active = selected !== undefined || sorted !== null;
  const options = useMemo(
    () => (open ? aoSuiviOptions(allAos, filters, col.key) : []),
    [open, allAos, filters, col.key],
  );
  const q = search.trim().toLocaleLowerCase("fr");
  const shown = q ? options.filter((o) => o.value.toLocaleLowerCase("fr").includes(q)) : options;
  const isChecked = (v: string) => selected === undefined || selected.includes(v);
  const allShownChecked = shown.every((o) => isChecked(o.value));

  function setSelected(next: string[] | undefined) {
    const copy = { ...filters };
    if (next === undefined || next.length === options.length) delete copy[col.key];
    else copy[col.key] = next;
    onFiltersChange(copy);
  }

  function toggle(v: string) {
    const current = selected ?? options.map((o) => o.value);
    setSelected(current.includes(v) ? current.filter((x) => x !== v) : [...current, v]);
  }

  function toggleShown() {
    const current = new Set(selected ?? options.map((o) => o.value));
    for (const o of shown) {
      if (allShownChecked) current.delete(o.value);
      else current.add(o.value);
    }
    setSelected([...current]);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-1 pr-1.5 text-left hover:text-foreground",
            col.align === "right" && "justify-end",
            active && "text-primary",
          )}
        >
          <span className="truncate">{col.label}</span>
          {sorted === "asc" ? (
            <ArrowDownAZ className="h-3.5 w-3.5 shrink-0" />
          ) : sorted === "desc" ? (
            <ArrowUpAZ className="h-3.5 w-3.5 shrink-0" />
          ) : null}
          <Filter
            className={cn(
              "h-3 w-3 shrink-0",
              selected !== undefined ? "fill-current" : "opacity-40",
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2 text-sm">
        <div className="flex gap-1">
          <Button
            size="sm"
            variant={sorted === "asc" ? "default" : "ghost"}
            className="h-7 flex-1 justify-start gap-1.5 px-2 text-xs"
            onClick={() => onSortChange(sorted === "asc" ? null : { key: col.key, dir: "asc" })}
          >
            <ArrowDownAZ className="h-3.5 w-3.5" />
            Croissant
          </Button>
          <Button
            size="sm"
            variant={sorted === "desc" ? "default" : "ghost"}
            className="h-7 flex-1 justify-start gap-1.5 px-2 text-xs"
            onClick={() => onSortChange(sorted === "desc" ? null : { key: col.key, dir: "desc" })}
          >
            <ArrowUpAZ className="h-3.5 w-3.5" />
            Décroissant
          </Button>
        </div>
        <Input
          autoFocus
          placeholder="Rechercher…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="mt-2 h-8 text-sm"
        />
        <div className="mt-2 max-h-64 overflow-y-auto rounded border">
          <label className="flex cursor-pointer items-center gap-2 border-b px-2 py-1.5 font-medium hover:bg-muted/50">
            <Checkbox checked={allShownChecked} onCheckedChange={toggleShown} />
            {q ? "(Sélectionner les résultats)" : "(Tout sélectionner)"}
          </label>
          {shown.map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer items-start gap-2 px-2 py-1 hover:bg-muted/50"
            >
              <Checkbox
                className="mt-0.5"
                checked={isChecked(o.value)}
                onCheckedChange={() => toggle(o.value)}
              />
              <span className="line-clamp-2 min-w-0 flex-1">{o.value}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.count}</span>
            </label>
          ))}
          {shown.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">Aucune valeur</p>
          ) : null}
        </div>
        <div className="mt-2 flex justify-between">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            disabled={selected === undefined}
            onClick={() => setSelected(undefined)}
          >
            Effacer le filtre
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={() => setOpen(false)}>
            OK
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
