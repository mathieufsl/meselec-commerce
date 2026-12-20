import { memo } from "react";
import type { ProspectionCommune } from "@/data/prospectionCommunes";
import type { ProspectionCommuneState } from "@/lib/prospection/api";
import { aggloBadgeClass, statusLabel, statusSelectClass } from "@/lib/prospection/ui";
import { departementShortLabel } from "@/lib/prospection/crmUi";
import { cn } from "@/lib/utils";
import { ResponsableBadges } from "@/components/prospection/ProspectionResponsablesPicker";
import { extractContacts } from "@/lib/aoSuivi";
import { ChevronRight, Phone } from "lucide-react";

type Props = {
  commune: ProspectionCommune;
  row: ProspectionCommuneState;
  isDirty: boolean;
  onOpenDetail: (commune: ProspectionCommune) => void;
};

export const ProspectionCommuneMobileCard = memo(function ProspectionCommuneMobileCard({
  commune,
  row,
  isDirty,
  onOpenDetail,
}: Props) {
  // Premier numéro trouvé dans le contact ou les notes : appel en un tap.
  const phone = extractContacts([row.contact, row.notes].filter(Boolean).join(" ")).phones[0];
  // Le numéro est déjà sur le bouton d'appel : on ne le répète pas dans le texte.
  const details = [row.contact, row.notes]
    .map((t) =>
      (phone && t ? t.replace(phone, "") : (t ?? "")).replace(/^[\s·,;:-]+|[\s·,;:-]+$/g, ""),
    )
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpenDetail(commune)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenDetail(commune);
        }
      }}
      className={cn(
        "flex w-full cursor-pointer items-start gap-3 rounded-2xl border bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/60",
        isDirty && "ring-1 ring-primary/30",
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold leading-tight">
              <span className="mr-1.5 text-[10px] font-bold text-muted-foreground">
                {departementShortLabel(commune.departement)}
              </span>
              {commune.ville}
            </p>
            <p className="text-xs text-muted-foreground">
              {commune.habitants.toLocaleString("fr")} hab.
            </p>
          </div>
          <span
            className={cn(
              "shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold",
              statusSelectClass(row.status),
            )}
          >
            {statusLabel(row.status)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-block max-w-full rounded-md px-2 py-0.5 text-[10px] font-semibold leading-snug",
              aggloBadgeClass(commune.agglo),
            )}
          >
            {commune.agglo || "N/A"}
          </span>
          <ResponsableBadges value={row.responsables} />
          {row.prestataire ? (
            <span className="truncate text-xs font-medium text-success">{row.prestataire}</span>
          ) : null}
        </div>

        {details ? <p className="line-clamp-2 text-xs text-muted-foreground">{details}</p> : null}

        {phone ? (
          <a
            href={`tel:${phone.replace(/[\s.-]/g, "")}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground"
          >
            <Phone className="h-3.5 w-3.5" />
            {phone}
          </a>
        ) : null}

        {isDirty ? (
          <p className="text-[11px] font-medium text-warning">Modifications non enregistrées</p>
        ) : null}
      </div>

      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
    </div>
  );
});
