import { useState } from "react";
import {
  Check,
  ChevronDown,
  CopyPlus,
  Eye,
  History,
  PencilLine,
  Star,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import type { StratPlanBranch, StratPlanVersion } from "@/lib/stratPlanState";

const shortDate = (d: Date) =>
  d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Menu des versions de travail dans l'en-tête de /strategie : chaque version est modifiable
 * et enregistrée à part ; une seule est officielle (celle que tout le monde voit par défaut).
 */
export function StratVersionSwitcher({
  branches,
  activeId,
  viewing,
  canEdit,
  onOpen,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onMakeOfficial,
  onHistory,
}: {
  branches: StratPlanBranch[];
  activeId: string;
  /** Copie de l'historique affichée en consultation, s'il y en a une. */
  viewing: StratPlanVersion | null;
  canEdit: boolean;
  onOpen: () => void;
  onSelect: (b: StratPlanBranch) => void;
  onCreate: (label: string) => Promise<void>;
  onRename: (label: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onMakeOfficial: () => Promise<void>;
  onHistory: () => void;
}) {
  const [dialog, setDialog] = useState<null | "create" | "rename" | "delete" | "official">(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);

  const active = branches.find((b) => b.id === activeId) ?? null;
  const activeLabel = active?.label ?? "Version officielle";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setDialog(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const openText = (kind: "create" | "rename") => {
    setLabel(kind === "rename" ? activeLabel : "");
    setDialog(kind);
  };

  return (
    <>
      <DropdownMenu onOpenChange={(o) => o && onOpen()}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "h-8 max-w-[280px] gap-1.5",
              viewing &&
                "border-amber-400/70 bg-amber-500/10 text-amber-800 hover:bg-amber-500/15 dark:text-amber-200",
            )}
          >
            {viewing ? (
              <Eye className="h-3.5 w-3.5 shrink-0" />
            ) : active?.isOfficial ? (
              <Star className="h-3.5 w-3.5 shrink-0 fill-current" />
            ) : (
              <PencilLine className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{viewing ? viewing.label : activeLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">
            Versions de travail
          </DropdownMenuLabel>
          <div className="max-h-72 overflow-y-auto">
            {branches.map((b) => {
              const current = b.id === activeId && !viewing;
              return (
                <DropdownMenuItem
                  key={b.id}
                  onSelect={() => onSelect(b)}
                  className="flex items-start gap-2 py-2"
                >
                  <Check
                    className={cn("mt-0.5 h-4 w-4 shrink-0", current ? "opacity-100" : "opacity-0")}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{b.label}</span>
                      {b.isOfficial ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[color:var(--color-primary-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--color-primary-active)] dark:text-[color:var(--color-primary)]">
                          <Star className="h-2.5 w-2.5 fill-current" />
                          Officielle
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {b.updatedAt ? `Modifiée le ${shortDate(b.updatedAt)}` : "Jamais modifiée"}
                      {b.createdByName ? ` · ${b.createdByName}` : ""}
                    </p>
                  </div>
                </DropdownMenuItem>
              );
            })}
          </div>

          {canEdit ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => openText("create")} className="gap-2">
                <CopyPlus className="h-4 w-4" />
                Nouvelle version (copie de celle-ci)…
              </DropdownMenuItem>
              {active && !viewing ? (
                <>
                  <DropdownMenuItem onSelect={() => openText("rename")} className="gap-2">
                    <Type className="h-4 w-4" />
                    Renommer « {activeLabel} »…
                  </DropdownMenuItem>
                  {!active.isOfficial ? (
                    <>
                      <DropdownMenuItem onSelect={() => setDialog("official")} className="gap-2">
                        <Star className="h-4 w-4" />
                        En faire la version officielle
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => setDialog("delete")}
                        className="gap-2 text-destructive focus:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                        Supprimer cette version
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onHistory} className="gap-2">
            <History className="h-4 w-4" />
            Historique et sauvegardes…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={dialog === "create" || dialog === "rename"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {dialog === "create" ? "Nouvelle version de travail" : "Renommer la version"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "create"
                ? `Elle part d'une copie de « ${viewing ? viewing.label : activeLabel} ». Vos modifications y seront enregistrées sans toucher aux autres versions.`
                : "Le nouveau nom est visible par tout le monde."}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={label}
            maxLength={80}
            placeholder="Ex. Hypothèses compta, Scénario prudent…"
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && label.trim() && !busy)
                void run(() => (dialog === "create" ? onCreate : onRename)(label.trim()));
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Annuler
            </Button>
            <Button
              disabled={!label.trim() || busy}
              onClick={() =>
                void run(() => (dialog === "create" ? onCreate : onRename)(label.trim()))
              }
            >
              {dialog === "create" ? "Créer et ouvrir" : "Renommer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={dialog === "official" || dialog === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialog === "official"
                ? `Faire de « ${activeLabel} » la version officielle ?`
                : `Supprimer « ${activeLabel} » ?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === "official"
                ? "C'est elle que tout le monde verra en ouvrant Stratégie. L'ancienne version officielle reste disponible dans la liste."
                : "Cette version de travail et ses chiffres seront supprimés. Les autres versions ne changent pas."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={
                dialog === "delete"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              onClick={(e) => {
                e.preventDefault();
                void run(dialog === "official" ? onMakeOfficial : onDelete);
              }}
            >
              {dialog === "official" ? "Rendre officielle" : "Supprimer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
