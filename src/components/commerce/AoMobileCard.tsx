import { AlertTriangle, Footprints, Paperclip, UserRound } from "lucide-react";
import { AO_STATUT_STYLES } from "@/lib/aoStatusStyles";
import { aoEcheance, chiffreurAAttribuer, ECHEANCE_TONE } from "@/lib/aoSuivi";
import { AO_SECTEUR_LABELS, AO_STATUT_LABELS, type AppelOffre } from "@/lib/commerceTypes";
import { cleanDisplaySeparators } from "@/lib/displayText";
import { cn } from "@/lib/utils";

/** Carte d'AO sur téléphone : échéance, objet, acheteur et l'état du suivi en un coup d'œil. */
export function AoMobileCard({
  ao,
  docCount,
  showStatut,
  onSelect,
}: {
  ao: AppelOffre;
  docCount?: number | undefined;
  showStatut: boolean;
  onSelect: (ao: AppelOffre) => void;
}) {
  const echeance = aoEcheance(ao);
  const donneur = ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "";
  const aAttribuer = chiffreurAAttribuer(ao);
  const secteurs = (ao.ao_secteurs ?? []).map((s) => s.secteur);

  return (
    <button
      type="button"
      onClick={() => onSelect(ao)}
      className="relative block w-full overflow-hidden rounded-2xl border border-border/60 bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/50"
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", AO_STATUT_STYLES[ao.statut].bar)} />

      <div className="flex items-center gap-2 pl-1">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            ECHEANCE_TONE[echeance.tone],
          )}
        >
          {echeance.countdown ? <span>{echeance.countdown}</span> : null}
          {echeance.countdown ? <span className="opacity-50">·</span> : null}
          <span className="font-medium">{echeance.label}</span>
        </span>
        {showStatut ? (
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
            <span className={cn("h-1.5 w-1.5 rounded-full", AO_STATUT_STYLES[ao.statut].dot)} />
            {AO_STATUT_LABELS[ao.statut]}
          </span>
        ) : null}
      </div>

      <p className="mt-2 line-clamp-2 pl-1 text-[15px] font-semibold leading-snug">
        {cleanDisplaySeparators(ao.titre)}
      </p>
      <p className="mt-0.5 truncate pl-1 text-sm text-muted-foreground">
        {donneur}
        {ao.lieu ? ` (${ao.lieu})` : ""}
        {secteurs.length ? ` · ${secteurs.map((s) => AO_SECTEUR_LABELS[s]).join(", ")}` : ""}
      </p>

      <div className="mt-2.5 flex flex-wrap gap-1.5 pl-1 text-xs">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium",
            aAttribuer
              ? "bg-red-500/15 text-red-700 dark:text-red-300"
              : "bg-muted text-foreground/80",
          )}
        >
          <UserRound className="h-3.5 w-3.5" />
          {ao.chiffreur?.trim() || (aAttribuer ? "À attribuer" : "—")}
        </span>
        {ao.visite_statut === "obligatoire" ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-orange-500/15 px-2 py-1 font-medium text-orange-700 dark:text-orange-300">
            <Footprints className="h-3.5 w-3.5" />
            Visite obligatoire
          </span>
        ) : ao.visite_statut === "faite" ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-1 font-medium text-emerald-700 dark:text-emerald-300">
            <Footprints className="h-3.5 w-3.5" />
            Visite faite
          </span>
        ) : null}
        {ao.certifs_alerte ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2 py-1 font-medium text-red-700 dark:text-red-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Certif
          </span>
        ) : null}
        {docCount ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-muted-foreground">
            <Paperclip className="h-3.5 w-3.5" />
            {docCount}
          </span>
        ) : null}
      </div>
    </button>
  );
}
