import { Eye } from "lucide-react";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import { moduleForPath, type DafModuleId } from "@/finance/lib/dafModules";
import { cn } from "@/lib/utils";

/** Bandeau « lecture seule » si le module courant n'est pas en éditeur. */
export function ModuleReadOnlyBanner({
  module,
  className,
}: {
  module?: DafModuleId | null;
  className?: string;
}) {
  const { canWrite, canRead, loading } = useDafPermissions();
  const mod =
    module ??
    (typeof window !== "undefined" ? moduleForPath(window.location.pathname) : null);
  if (loading || !mod || !canRead(mod) || canWrite(mod)) return null;
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border/70 bg-muted/50 px-3 py-2 text-xs text-muted-foreground",
        className,
      )}
      role="status"
    >
      <Eye className="h-3.5 w-3.5 shrink-0" />
      Mode lecteur : vous voyez les mêmes données, sans pouvoir les modifier.
    </div>
  );
}

/** true si l'utilisateur peut écrire sur le module (ou admin). */
export function useCanEditModule(module: DafModuleId): boolean {
  const { canWrite } = useDafPermissions();
  return canWrite(module);
}
