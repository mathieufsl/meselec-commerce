import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Badge lecture seule — données issues de Pennylane. */
export function PennylaneBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "border border-info/30 bg-info-subtle font-normal text-info",
        className,
      )}
    >
      Sync Pennylane
    </Badge>
  );
}

/** Conteneur lecture seule (fond teinté). */
export function SyncedDataBox({
  children,
  className,
  showBadge = true,
}: {
  children: React.ReactNode;
  className?: string;
  showBadge?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-info/20 bg-info-subtle/40 p-3",
        className,
      )}
    >
      {showBadge ? (
        <div className="mb-2">
          <PennylaneBadge />
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** Style pour champs éditables (saisie manuelle). */
export function editableFieldClassName(extra?: string) {
  return cn(
    "border-dashed border-border bg-background shadow-none focus-visible:border-solid",
    extra,
  );
}

export function ManualEditHint({ className }: { className?: string }) {
  return <p className={cn("text-[10px] text-muted-foreground", className)}>Saisie manuelle</p>;
}
