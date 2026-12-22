import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  Download,
  Eye,
  History,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
import {
  deleteStratPlanVersion,
  downloadStratPlanState,
  listStratPlanVersions,
  parseStratPlanFile,
  type StratPlanState,
  type StratPlanVersion,
} from "@/lib/stratPlanState";

const KIND_LABEL: Record<StratPlanVersion["kind"], string> = {
  manual: "Version",
  auto: "Auto du jour",
  restore: "Avant restauration",
};

const KIND_CLASS: Record<StratPlanVersion["kind"], string> = {
  manual:
    "border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-subtle)] text-[color:var(--color-primary-active)] dark:text-[color:var(--color-primary)]",
  auto: "border-border bg-muted text-muted-foreground",
  restore:
    "border-[color:var(--color-accent-subtle)] bg-[color:var(--color-accent-subtle)] text-cyan-800 dark:text-cyan-300",
};

const dateFmt = (d: Date) =>
  d.toLocaleString("fr-FR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function StratVersionsSheet({
  open,
  onOpenChange,
  remote,
  canEdit,
  lastSavedAt,
  getCurrentState,
  onCreateVersion,
  onRestoreVersion,
  onImportState,
  onViewVersion,
  viewingId,
  planId,
  planLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  remote: boolean;
  canEdit: boolean;
  lastSavedAt: Date | null;
  getCurrentState: () => Promise<StratPlanState | null>;
  onCreateVersion: (label: string) => Promise<void>;
  onRestoreVersion: (version: StratPlanVersion) => Promise<void>;
  onImportState: (state: StratPlanState, fileName: string) => Promise<void>;
  onViewVersion: (version: StratPlanVersion) => void;
  viewingId: string | null;
  planId: string;
  planLabel: string;
}) {
  const [versions, setVersions] = useState<StratPlanVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<StratPlanVersion | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StratPlanVersion | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    if (!remote) return;
    setLoading(true);
    try {
      setVersions(await listStratPlanVersions(planId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [remote, planId]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const createVersion = () =>
    run("create", async () => {
      const name = label.trim() || `Version du ${new Date().toLocaleDateString("fr-FR")}`;
      await onCreateVersion(name);
      setLabel("");
      toast.success(`« ${name} » enregistrée`);
      await refresh();
    });

  const exportJson = () =>
    run("export", async () => {
      const state = await getCurrentState();
      if (!state) throw new Error("Plan pas encore chargé.");
      downloadStratPlanState(state);
    });

  const importJson = (file: File) =>
    run("import", async () => {
      const state = parseStratPlanFile(await file.text());
      await onImportState(state, file.name);
      toast.success("Sauvegarde importée");
      await refresh();
    });

  const manualCount = versions.filter((v) => v.kind === "manual").length;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b px-5 py-4 text-left">
            <SheetTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-[color:var(--color-primary)]" />
              Historique de « {planLabel} »
            </SheetTitle>
            <SheetDescription>
              Chaque modification de cette version de travail est enregistrée automatiquement. Figez
              une copie avant un changement important pour pouvoir y revenir.
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {/* État de la sauvegarde */}
            <div
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3.5",
                remote
                  ? "border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-subtle)]"
                  : "border-amber-300/60 bg-amber-500/10",
              )}
            >
              {remote ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--color-primary)]" />
              ) : (
                <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              )}
              <div className="text-sm">
                <p className="font-semibold">
                  {remote ? "Sauvegarde automatique active" : "Sauvegarde partagée inactive"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {remote
                    ? lastSavedAt
                      ? `Dernier enregistrement : ${dateFmt(lastSavedAt)}. Une copie automatique est gardée chaque jour.`
                      : "Aucune modification enregistrée pour l'instant."
                    : "Les saisies restent sur cet appareil. Exportez un fichier pour les garder."}
                </p>
              </div>
            </div>

            {/* Créer une version */}
            {remote && canEdit ? (
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Figer une copie
                </p>
                <div className="flex gap-2">
                  <Input
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Ex. Hypothèse haute, budget validé CA…"
                    maxLength={120}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void createVersion();
                    }}
                  />
                  <Button onClick={() => void createVersion()} disabled={busy !== null}>
                    {busy === "create" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span className="ml-1.5">Enregistrer</span>
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Fichier */}
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => void exportJson()} disabled={busy !== null}>
                <Download className="mr-1.5 h-4 w-4" />
                Exporter
              </Button>
              <Button
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={busy !== null || (remote && !canEdit)}
              >
                <Upload className="mr-1.5 h-4 w-4" />
                Importer
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void importJson(f);
                }}
              />
            </div>

            {/* Historique */}
            {remote ? (
              <div className="mt-6">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Historique
                  </p>
                  <span className="text-xs text-muted-foreground">
                    {versions.length} version{versions.length > 1 ? "s" : ""}
                    {manualCount ? ` · ${manualCount} nommée${manualCount > 1 ? "s" : ""}` : ""}
                  </span>
                </div>
                {loading ? (
                  <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Chargement…
                  </div>
                ) : versions.length === 0 ? (
                  <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                    Aucune version pour l'instant.
                    <br />
                    La première copie automatique sera créée à la prochaine modification.
                  </div>
                ) : (
                  <ol className="relative ml-2 border-l border-border">
                    {versions.map((v) => (
                      <li key={v.id} className="group relative pb-4 pl-5 last:pb-0">
                        <span
                          className={cn(
                            "absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-background",
                            v.kind === "manual"
                              ? "bg-[color:var(--color-primary)]"
                              : v.kind === "restore"
                                ? "bg-[color:var(--color-accent)]"
                                : "bg-muted-foreground/50",
                          )}
                        />
                        <div className="rounded-lg border bg-card px-3 py-2.5 transition-colors group-hover:border-foreground/20">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">{v.label}</p>
                              <p className="text-xs text-muted-foreground">
                                {dateFmt(v.createdAt)}
                                {v.createdByName ? ` · ${v.createdByName}` : ""}
                              </p>
                            </div>
                            <Badge
                              variant="outline"
                              className={cn(
                                "shrink-0 text-[10px] font-semibold",
                                KIND_CLASS[v.kind],
                              )}
                            >
                              {KIND_LABEL[v.kind]}
                            </Badge>
                          </div>
                          <div className="mt-2 flex gap-1.5">
                            <Button
                              size="sm"
                              variant={viewingId === v.id ? "default" : "outline"}
                              className="h-7 px-2.5 text-xs"
                              disabled={busy !== null}
                              onClick={() => onViewVersion(v)}
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              {viewingId === v.id ? "Affichée" : "Afficher"}
                            </Button>
                            {canEdit ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs"
                                  disabled={busy !== null}
                                  onClick={() => setConfirmRestore(v)}
                                >
                                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                  Restaurer
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                                  disabled={busy !== null}
                                  onClick={() => setConfirmDelete(v)}
                                  aria-label={`Supprimer ${v.label}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={confirmRestore !== null}
        onOpenChange={(o) => !o && setConfirmRestore(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurer « {confirmRestore?.label} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le plan actuel est d'abord copié dans l'historique (« Avant restauration »), vous
              pourrez donc y revenir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const v = confirmRestore;
                setConfirmRestore(null);
                if (v)
                  void run("restore", async () => {
                    await onRestoreVersion(v);
                    toast.success(`« ${v.label} » restaurée`);
                    await refresh();
                  });
              }}
            >
              Restaurer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {confirmDelete?.label} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette version sera définitivement retirée de l'historique. Le plan actuel ne change
              pas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const v = confirmDelete;
                setConfirmDelete(null);
                if (v)
                  void run("delete", async () => {
                    await deleteStratPlanVersion(v.id);
                    await refresh();
                  });
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
