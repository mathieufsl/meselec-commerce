import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { AlertTriangle, ExternalLink, FolderOpen, Paperclip } from "lucide-react";
import { StatusBadge } from "@/components/commerce/AppShell";
import { AoSecteurBadges } from "@/components/commerce/CommerceSecteurKpiBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useResizableColumns } from "@/hooks/useResizableColumns";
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
import { cn } from "@/lib/utils";

export type AoSuiviPatch = Partial<
  Pick<
    AppelOffre,
    | "date_limite_depot"
    | "heure_limite_depot"
    | "chiffreur"
    | "lots_pour_nous"
    | "visite_statut"
    | "visite_note"
    | "certifs_exigees"
    | "certifs_alerte"
  >
>;

type ColKey =
  | "date"
  | "dossier"
  | "statut"
  | "titre"
  | "acheteur"
  | "lots"
  | "chiffreur"
  | "visite"
  | "certifs"
  | "montant";

const COLUMNS: Array<{ key: ColKey; label: string; width: number; align?: "right" }> = [
  { key: "date", label: "Date limite", width: 130 },
  { key: "dossier", label: "Dossier SharePoint", width: 170 },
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

const CELL = "border-r border-border/60 px-2.5 py-2 align-top";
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
  docCounts,
  canEdit,
  showStatut,
  onSave,
}: {
  aos: AppelOffre[];
  docCounts: Record<string, number>;
  canEdit: boolean;
  showStatut: boolean;
  onSave: (aoId: string, patch: AoSuiviPatch) => Promise<unknown>;
}) {
  const { widths, startResize, resetColumn } = useResizableColumns(
    "ao-suivi:col-widths",
    DEFAULT_WIDTHS,
  );
  const columns = showStatut ? COLUMNS : COLUMNS.filter((c) => c.key !== "statut");
  const totalWidth = columns.reduce((s, c) => s + widths[c.key], 0);

  const chiffreurSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const ao of aos) {
      const c = ao.chiffreur?.trim();
      if (c && !c.includes("?")) set.add(c);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }, [aos]);

  async function save(aoId: string, patch: AoSuiviPatch) {
    try {
      await onSave(aoId, patch);
    } catch (e) {
      toast.error("Modification non enregistrée", {
        description: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return (
    <table
      className="table-fixed border-collapse text-sm"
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
                "relative truncate border-r border-border/60 px-2.5 py-2 font-semibold",
                col.align === "right" ? "text-right" : "text-left",
                i === 0 && STICKY_FIRST_COL,
              )}
            >
              {col.label}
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
            save={(patch) => save(ao.id, patch)}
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
  const listId = `chiffreurs-${ao.id}`;

  return (
    <tr className="group border-b transition-colors hover:bg-muted/40">
      {/* Date limite */}
      <DateCell ao={ao} canEdit={canEdit} urgent={urgent} save={save} />

      {/* Dossier SharePoint */}
      <td className={cn(CELL, "break-words")}>
        {ao.sharepoint_url ? (
          <a
            href={ao.sharepoint_url}
            target="_blank"
            rel="noreferrer"
            title="Ouvrir le dossier SharePoint"
            className="inline-flex max-w-full items-start gap-1 font-medium text-primary hover:underline"
          >
            <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-all">{folder ?? "Dossier"}</span>
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {docCount ? (
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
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
          to="/appels-offres/$aoId"
          params={{ aoId: ao.id }}
          className="font-medium leading-snug hover:text-primary hover:underline"
        >
          {titre}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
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
        listId={listId}
        onCommit={(v) => save({ chiffreur: v })}
      >
        <datalist id={listId}>
          {chiffreurSuggestions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </TextCell>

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
  listId,
  prefix,
  action,
  children,
  onCommit,
}: {
  value: string | null | undefined;
  canEdit: boolean;
  multiline?: boolean;
  placeholder?: string;
  className?: string | undefined;
  listId?: string;
  prefix?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  onCommit: (value: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;

  function commit() {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (next !== (value ?? "").trim()) void onCommit(next === "" ? null : next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commit();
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
            onBlur={commit}
            onKeyDown={onKeyDown}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-0 resize-y bg-background px-1.5 py-1 text-sm text-foreground"
          />
        ) : (
          <Input
            autoFocus
            value={draft}
            list={listId}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={onKeyDown}
            onFocus={(e) => e.currentTarget.select()}
            className="h-7 bg-background px-1.5 text-sm text-foreground"
          />
        )
      ) : (
        <div className="min-h-5 whitespace-pre-wrap pr-4 leading-snug">
          {prefix}
          {value ? value : <span className="italic opacity-60">{placeholder}</span>}
        </div>
      )}
      {!editing ? action : null}
      {children}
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
      <p className="font-semibold">{formatDateLimite(ao.date_limite_depot) || "Sans date"}</p>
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
      <PopoverContent align="start" className="w-64 space-y-3">
        <p className="text-sm font-medium">Date limite de remise</p>
        <div className="flex gap-2">
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-8"
          />
          <Input
            type="time"
            value={heure}
            onChange={(e) => setHeure(e.target.value)}
            className="h-8 w-24"
          />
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
