import { CheckCircle2, ChevronDown, ChevronUp, Loader2, Circle } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type SyncStepStatus = "pending" | "running" | "done" | "error" | "skipped";

export type SyncStep = {
  id: string;
  label: string;
  detail?: string | undefined;
  status: SyncStepStatus;
};

/** Indicateur compact coin bas-droit — n’assombrit pas l’écran. */
export function SyncProgressDialog({
  open,
  title = "Synchronisation Pennylane",
  steps,
  elapsedMs,
}: {
  open: boolean;
  title?: string;
  steps: SyncStep[];
  elapsedMs: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const elapsedSec = Math.max(0, Math.round(elapsedMs / 1000));
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const running = steps.find((s) => s.status === "running");
  const hasError = steps.some((s) => s.status === "error");

  useEffect(() => {
    if (open) setCollapsed(false);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-20 right-3 z-[80] w-[min(22rem,calc(100vw-1.5rem))] lg:bottom-4"
      role="status"
      aria-live="polite"
    >
      <div className="pointer-events-auto overflow-hidden rounded-xl border border-border/80 bg-card shadow-lg ring-1 ring-black/5">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/40"
          onClick={() => setCollapsed((v) => !v)}
        >
          {hasError ? (
            <Circle className="h-4 w-4 shrink-0 text-error" />
          ) : (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {running ? running.label : hasError ? "Erreur" : "Terminé"} · {done}/{steps.length} ·{" "}
              {elapsedSec}s
            </p>
          </div>
          {collapsed ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          )}
        </button>

        {!collapsed ? (
          <ul className="max-h-56 space-y-1 overflow-y-auto border-t border-border/60 px-2 py-2">
            {steps.map((step) => (
              <li key={step.id} className="flex items-start gap-2 rounded-md px-1.5 py-1">
                <StepIcon status={step.status} />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-xs font-medium leading-tight",
                      step.status === "error" && "text-error",
                      step.status === "pending" && "text-muted-foreground",
                    )}
                  >
                    {step.label}
                  </p>
                  {step.detail ? (
                    <p className="text-[10px] text-muted-foreground">{step.detail}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="h-1 bg-muted">
          <div
            className={cn("h-full transition-all", hasError ? "bg-error" : "bg-primary")}
            style={{ width: `${Math.round((done / Math.max(steps.length, 1)) * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function StepIcon({ status }: { status: SyncStepStatus }) {
  if (status === "done")
    return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />;
  if (status === "running")
    return <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-primary" />;
  if (status === "error") return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-error" />;
  if (status === "skipped")
    return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />;
}
