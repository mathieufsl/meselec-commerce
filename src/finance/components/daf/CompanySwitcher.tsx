import { useEffect, useMemo, useState } from "react";
import { Building2, Check, ChevronDown, Search, X } from "lucide-react";
import { useCompanySelection } from "@/finance/lib/companySelection";
import { DAF_SOCIETE_BY_ID, DEFAULT_SOCIETE_ID } from "@/finance/lib/societes";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((id) => setB.has(id));
}

export function CompanySwitcher({
  className,
  compact = false,
}: {
  className?: string;
  /** Sans la pastille de sélection, quand la place est comptée. */
  compact?: boolean;
}) {
  const {
    societes,
    selectedSocieteIds,
    isConsolidated,
    selectionLabel,
    primarySociete,
    setSelectedSocieteIds,
    clearSelection,
  } = useCompanySelection();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draftIds, setDraftIds] = useState<string[]>(selectedSocieteIds);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraftIds([...selectedSocieteIds]);
      setPreviewId(selectedSocieteIds[0] ?? null);
      setQuery("");
    }
  }, [open, selectedSocieteIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return societes;
    return societes.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.nom.toLowerCase().includes(q) ||
        s.groupe.toLowerCase().includes(q),
    );
  }, [societes, query]);

  const previewSociete =
    (previewId ? DAF_SOCIETE_BY_ID[previewId] : null) ??
    DAF_SOCIETE_BY_ID[draftIds[0]!] ??
    primarySociete;

  const hasPendingChanges = !sameIds(draftIds, selectedSocieteIds);
  const canValidate = draftIds.length > 0;

  function toggleDraft(id: string) {
    setPreviewId(id);
    setDraftIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  }

  function selectAllDraft() {
    setDraftIds(societes.filter((s) => s.actif).map((s) => s.id));
  }

  function resetDraft() {
    setDraftIds([DEFAULT_SOCIETE_ID]);
    setPreviewId(DEFAULT_SOCIETE_ID);
  }

  function validate() {
    if (!canValidate) return;
    setSelectedSocieteIds(draftIds);
    setOpen(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setDraftIds([...selectedSocieteIds]);
      setQuery("");
    }
    setOpen(next);
  }

  return (
    <div className={cn("flex items-center gap-1.5 whitespace-nowrap", className)}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={societes
              .filter((x) => selectedSocieteIds.includes(x.id))
              .map((x) => x.code)
              .join(", ")}
            className="inline-flex h-8 max-w-full items-center gap-1 rounded-md px-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:h-7 sm:max-w-none"
          >
            <span className="truncate font-medium text-foreground/70">{primarySociete.groupe}</span>
            <span className="text-muted-foreground/50">/</span>
            <span className="truncate font-semibold text-foreground">{selectionLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="z-[100] w-[min(92vw,360px)] overflow-hidden p-0"
        >
          <div className="border-b p-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Rechercher"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 pl-8 text-sm"
              />
            </div>
          </div>
          <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Vos entreprises
          </p>
          <ScrollArea className="h-[220px]">
            <ul className="space-y-0.5 p-2 pt-0">
              {filtered.map((s) => {
                const checked = draftIds.includes(s.id);
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={cn(
                        "flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors",
                        checked ? "bg-primary/10 text-foreground" : "hover:bg-muted/60",
                        previewId === s.id && "ring-1 ring-primary/20",
                      )}
                      onClick={() => toggleDraft(s.id)}
                      onMouseEnter={() => setPreviewId(s.id)}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input bg-background",
                        )}
                      >
                        {checked ? <Check className="h-3 w-3" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">
                            {s.nom} ({s.code})
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">
                            {s.groupe}
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
          {previewSociete ? (
            <div className="border-t bg-muted/40 px-3 py-2.5 text-xs">
              <div className="mb-1.5 flex items-center gap-2">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-semibold">{previewSociete.nom}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-muted-foreground">
                {previewSociete.siren ? (
                  <div>
                    <dt className="text-[10px] uppercase">Siren</dt>
                    <dd className="font-medium text-foreground">{previewSociete.siren}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-[10px] uppercase">Groupe</dt>
                  <dd className="font-medium text-foreground">{previewSociete.groupe}</dd>
                </div>
              </dl>
            </div>
          ) : null}
          <div className="flex items-center gap-2 border-t p-2">
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={selectAllDraft}>
              Toutes
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={resetDraft}>
              Réinitialiser
            </Button>
            <Button
              size="sm"
              className="ml-auto h-7 text-xs"
              onClick={validate}
              disabled={!canValidate || !hasPendingChanges}
            >
              Valider
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {isConsolidated && !compact ? (
        <button
          type="button"
          className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-full border border-primary/30 bg-primary/5 px-1.5 text-[10px] font-medium text-primary sm:text-xs"
          onClick={clearSelection}
          aria-label="Réinitialiser la sélection"
        >
          <span className="hidden sm:inline">{selectionLabel}</span>
          <span className="sm:hidden">{selectedSocieteIds.length}</span>
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}
