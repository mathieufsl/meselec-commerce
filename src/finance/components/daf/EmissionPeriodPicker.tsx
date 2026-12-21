import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DATE_PERIOD_PRESET_OPTIONS,
  detectPeriodPreset,
  formatPeriodLabel,
  periodPresetRange,
  periodPresetSubLabel,
  type DatePeriodPresetId,
  type FiscalYearBounds,
} from "@/finance/lib/datePeriodPresets";
import { isoToday } from "@/finance/lib/treso/dates";
import { cn } from "@/lib/utils";

type Props = {
  from?: string;
  to?: string;
  settings?: FiscalYearBounds | null;
  onChange: (from: string | undefined, to: string | undefined) => void;
  /** Ouvre / focus les champs date personnalisée. */
  onCustomRequest?: () => void;
  className?: string;
  emptyLabel?: string;
};

export function EmissionPeriodPicker({
  from,
  to,
  settings,
  onChange,
  onCustomRequest,
  className,
  emptyLabel = "Date d'émission",
}: Props) {
  const [open, setOpen] = useState(false);
  const today = isoToday();
  const selected = detectPeriodPreset(from, to, settings, today);
  const triggerLabel =
    from && to ? formatPeriodLabel(from, to) : emptyLabel;

  function selectPreset(id: DatePeriodPresetId) {
    if (id === "personnalisee") {
      setOpen(false);
      onCustomRequest?.();
      return;
    }
    const range = periodPresetRange(id, settings, today);
    onChange(range.from, range.to);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
            from || to || open
              ? "border-primary/40 bg-primary/5 text-foreground"
              : "border-border/70 text-muted-foreground hover:bg-muted",
            className,
          )}
          title="Filtrer par date d'émission"
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{triggerLabel}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={6}
        collisionPadding={16}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="z-[60] w-[min(20rem,calc(100dvw-1.5rem))] max-h-[min(70dvh,calc(100dvh-3rem))] overflow-y-auto p-0"
      >
        <div className="divide-y divide-border/60">
          {DATE_PERIOD_PRESET_OPTIONS.map((opt) => {
            const isSelected = selected === opt.id;
            const sub =
              opt.id === "personnalisee"
                ? undefined
                : periodPresetSubLabel(opt.id, settings, today);
            return (
              <button
                key={opt.id}
                type="button"
                className={cn(
                  "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60",
                  isSelected && "bg-primary/5",
                )}
                onClick={() => selectPreset(opt.id)}
              >
                <span
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                    isSelected
                      ? "border-primary bg-primary"
                      : "border-muted-foreground/50",
                  )}
                  aria-hidden
                >
                  {isSelected ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-foreground">
                    {opt.label}
                  </span>
                  {sub ? (
                    <span className="block text-[11px] text-muted-foreground">{sub}</span>
                  ) : null}
                  {opt.id === "personnalisee" ? (
                    <span className="block text-[11px] text-primary">
                      Choisir des dates précises
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        {from || to ? (
          <div className="border-t border-border/60 p-2">
            <button
              type="button"
              className="w-full rounded-md px-2 py-1.5 text-left text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                onChange(undefined, undefined);
                setOpen(false);
              }}
            >
              Effacer la période d&apos;émission
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
