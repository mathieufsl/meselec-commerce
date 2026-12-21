import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fmtDateFr, fmtEuro } from "@/finance/lib/format";
import { cn } from "@/lib/utils";

/** Montant FR lisible : gras, tabular, négatif en rouge. */
export function MoneyText({
  value,
  className,
  muted,
  size = "sm",
}: {
  value: number;
  className?: string | undefined;
  muted?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const sizeClass =
    size === "xl"
      ? "text-3xl font-bold tracking-tight"
      : size === "lg"
        ? "text-base font-semibold"
        : size === "md"
          ? "text-sm font-semibold"
          : "text-sm font-semibold";
  return (
    <span
      className={cn(
        "tabular-nums",
        sizeClass,
        value < 0 ? "text-error" : muted ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      {fmtEuro(value)}
    </span>
  );
}

export function DateText({
  value,
  className,
}: {
  value?: string | null | undefined;
  className?: string;
}) {
  const label = fmtDateFr(value);
  if (!label) return null;
  return <span className={cn("text-[11px] text-muted-foreground", className)}>{label}</span>;
}

export function StatusPill({
  label,
  toneClass,
  className,
}: {
  label: string;
  toneClass?: string | undefined;
  className?: string | undefined;
}) {
  if (!label) return null;
  return (
    <Badge
      variant="secondary"
      className={cn("shrink-0 text-[10px] font-medium", toneClass, className)}
    >
      {label}
    </Badge>
  );
}

export function MetaField({ label, value }: { label: string; value: ReactNode }) {
  if (value == null || value === "") return null;
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <div className="text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}

type Col<T> = {
  id: string;
  header: string;
  align?: "left" | "right";
  className?: string | undefined;
  cell: (row: T) => ReactNode;
  /** Masquer la colonne si aucune ligne n’a de valeur utile. */
  hideIfEmpty?: (row: T) => unknown;
};

/** Table compacte : colonnes vides masquées, montants à droite, lignes cliquables. */
export function ReadableTable<T extends { id: string }>({
  rows,
  columns,
  onRowClick,
  selectedId,
  empty,
  footer,
}: {
  rows: T[];
  columns: Col<T>[];
  onRowClick?: (row: T) => void;
  selectedId?: string;
  empty?: string;
  footer?: ReactNode;
}) {
  const visible = columns.filter((col) => {
    if (!col.hideIfEmpty) return true;
    return rows.some((row) => {
      const v = col.hideIfEmpty!(row);
      if (v == null) return false;
      if (typeof v === "string") return v.trim().length > 0;
      return true;
    });
  });

  if (rows.length === 0) {
    return (
      <p className="px-3 py-8 text-center text-xs text-muted-foreground">
        {empty ?? "Aucune ligne"}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {visible.map((col) => (
              <TableHead
                key={col.id}
                className={cn(
                  "h-9 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground",
                  col.align === "right" && "text-right",
                  col.className,
                )}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              data-state={selectedId === row.id ? "selected" : undefined}
              className={cn(
                onRowClick && "cursor-pointer",
                selectedId === row.id && "bg-primary/5",
              )}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {visible.map((col) => (
                <TableCell
                  key={col.id}
                  className={cn(
                    "py-2.5 text-sm",
                    col.align === "right" && "text-right",
                    col.className,
                  )}
                >
                  {col.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {footer}
        </TableBody>
      </Table>
    </div>
  );
}

/** Ligne de liste style Pennylane (date · titre · montant · badge). */
export function InvoiceListItem({
  active,
  date,
  title,
  subtitle,
  amount,
  statusLabel,
  statusTone,
  onClick,
}: {
  active?: boolean;
  date?: string | null | undefined;
  title: string;
  subtitle?: string;
  amount: number;
  statusLabel?: string | undefined;
  statusTone?: string | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full flex-col gap-1 border-b border-border/50 px-3 py-2.5 text-left transition-colors",
        active ? "bg-primary/8" : "hover:bg-muted/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <DateText value={date ?? null} />
        <MoneyText value={amount} size="md" />
      </div>
      <p className="truncate text-sm font-medium leading-snug">{title}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] text-muted-foreground">{subtitle || ""}</span>
        {statusLabel ? <StatusPill label={statusLabel} toneClass={statusTone} /> : null}
      </div>
    </button>
  );
}
