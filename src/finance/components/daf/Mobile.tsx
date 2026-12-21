import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Rend une vue "table" sur desktop et une vue "cartes" sur mobile.
 */
export function ResponsiveRecords({
  table,
  cards,
  className,
}: {
  table: ReactNode;
  cards: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="hidden md:block">{table}</div>
      <div className="md:hidden">{cards}</div>
    </div>
  );
}

export type RecordField = {
  label: string;
  value: ReactNode;
  tone?: string;
  emphasis?: boolean;
  full?: boolean;
};

/**
 * Carte "enregistrement" lisible au pouce : titre, sous-titre, badge, paires label/valeur.
 */
export function RecordCard({
  title,
  subtitle,
  badge,
  fields,
  amount,
  amountTone,
  amountLabel,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  fields?: RecordField[];
  amount?: ReactNode;
  amountTone?: string;
  amountLabel?: string;
  actions?: ReactNode;
  className?: string;
}) {
  const visible = (fields ?? []).filter((f) => f.value !== null && f.value !== undefined);
  return (
    <article
      className={cn(
        "rounded-xl border border-border/70 bg-card p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold leading-tight">{title}</p>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {amount !== undefined ? (
            <span className={cn("text-sm font-bold tabular-nums", amountTone)}>{amount}</span>
          ) : null}
          {amountLabel ? (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {amountLabel}
            </span>
          ) : null}
          {badge}
        </div>
      </div>

      {visible.length > 0 ? (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border/60 pt-2.5">
          {visible.map((f) => (
            <div key={f.label} className={cn("min-w-0", f.full && "col-span-2")}>
              <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {f.label}
              </dt>
              <dd
                className={cn(
                  "truncate text-xs tabular-nums",
                  f.emphasis && "font-semibold",
                  f.tone,
                )}
              >
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {actions ? (
        <div className="mt-2.5 flex flex-wrap justify-end gap-2 border-t border-border/60 pt-2.5">
          {actions}
        </div>
      ) : null}
    </article>
  );
}

export function RecordCardList({
  children,
  empty = "Aucune donnée",
  className,
}: {
  children: ReactNode;
  empty?: string;
  className?: string;
}) {
  const hasChildren = Array.isArray(children)
    ? children.flat().filter(Boolean).length > 0
    : !!children;
  if (!hasChildren) {
    return (
      <p className="rounded-xl border border-dashed border-border/70 px-3 py-6 text-center text-xs text-muted-foreground">
        {empty}
      </p>
    );
  }
  return <div className={cn("space-y-2", className)}>{children}</div>;
}

/**
 * Bandeau d'onglets horizontal, collant sous le header, pensé pour le pouce.
 */
export function SectionTabsBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 -mx-3 mb-3 border-b border-border/60 bg-background/95 px-3 py-2 backdrop-blur lg:hidden">
      <div className="scrollbar-none flex gap-1.5 overflow-x-auto">{children}</div>
    </div>
  );
}

export function sectionTabClass(active: boolean) {
  return cn(
    "shrink-0 rounded-full px-3.5 py-2 text-xs font-medium transition-colors",
    active
      ? "bg-primary text-primary-foreground shadow-sm"
      : "bg-muted/60 text-muted-foreground active:bg-muted",
  );
}

/** Sélecteur de mois / colonne pour transformer un tableau large en vue mobile. */
export function ColumnPicker({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ key: string; label: string }>;
  value: string;
  onChange: (key: string) => void;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
      ) : null}
      <div className="scrollbar-none flex gap-1.5 overflow-x-auto pb-0.5">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(o.key)}
            className={sectionTabClass(o.key === value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
