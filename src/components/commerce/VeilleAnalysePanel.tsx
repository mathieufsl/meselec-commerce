import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import {
  AlertTriangle,
  BadgeCheck,
  ChevronDown,
  ExternalLink,
  FileText,
  FolderOpen,
  Footprints,
  Loader2,
  ScanSearch,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { supabase } from "@/integrations/supabase/client";
import { useAbandonnerAnalyseDce, useDemanderAnalyseDce, useEtatRobotDce } from "@/hooks/useVeille";
import { cn } from "@/lib/utils";
import {
  analyseEnAttenteApresEchec,
  analyseEnAttenteDuRobot,
  type VeilleAnnonceRow,
} from "@/lib/veille";
import { avancementRobot, diagnostiquerAttente, expliquerErreurRobot } from "@/lib/veilleRobot";
import {
  EXIGENCE_LABELS,
  VEILLE_ANALYSE_STATUT_LABELS,
  VISITE_LABELS,
  type VeilleDceFichier,
} from "@/lib/veilleAnalyse";
import { PLATEFORME_LABELS } from "@/lib/veilleAvis";

const VISITE_STYLES = {
  obligatoire: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  facultative: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  non_mentionnee: "bg-muted text-muted-foreground",
} as const;

function Puce({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
        className,
      )}
    >
      {children}
    </span>
  );
}

async function ouvrirPiece(fichier: VeilleDceFichier) {
  const { data, error } = await supabase.storage
    .from("veille-dce")
    .createSignedUrl(fichier.path, 300);
  if (error || !data) {
    toast.error("Impossible d'ouvrir le document");
    return;
  }
  window.open(data.signedUrl, "_blank", "noopener");
}

/**
 * Échec du robot en attente du prochain passage : rien ne tourne. On le dit
 * clairement et on propose de relancer tout de suite ou d'arrêter les essais.
 */
function EchecRobot({ annonce, canEdit }: { annonce: VeilleAnnonceRow; canEdit: boolean }) {
  const demander = useDemanderAnalyseDce();
  const abandonner = useAbandonnerAnalyseDce();
  return (
    <div className="w-full space-y-1.5 rounded-md bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300">
      <p className="flex items-start gap-1.5 font-medium">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
        <span className="[overflow-wrap:anywhere]">
          DCE non récupéré : {annonce.analyse_erreur}. Nouvel essai automatique demain à 7h17.
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-2 pl-5">
        {canEdit ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              className="h-7 text-xs"
              disabled={demander.isPending}
              onClick={() =>
                demander.mutate(annonce.id, {
                  onSuccess: (res) =>
                    toast.success(
                      res.lance ? "Robot relancé" : "Relance demandée pour le prochain passage",
                    ),
                  onError: (e: unknown) =>
                    toast.error(e instanceof Error ? e.message : "Relance impossible"),
                })
              }
            >
              Relancer maintenant
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              disabled={abandonner.isPending}
              onClick={() =>
                abandonner.mutate(annonce.id, {
                  onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Échec"),
                })
              }
            >
              Abandonner
            </Button>
          </>
        ) : null}
        {annonce.analyse_run_url ? (
          <a
            href={annonce.analyse_run_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-primary hover:underline"
          >
            journal du robot
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** Barre de progression du robot DCE : 5 étapes, de la demande au résultat. */
function BarreAvancement({ avancement }: { avancement: ReturnType<typeof avancementRobot> }) {
  return (
    <div
      className="basis-full space-y-1.5 py-1"
      aria-label={`Avancement : ${avancement.pourcent} %`}
    >
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-700",
            avancement.bloque ? "bg-amber-500" : "bg-primary",
          )}
          style={{ width: `${Math.max(avancement.pourcent, 4)}%` }}
        />
      </div>
      <ol className="grid grid-cols-5 gap-1 text-[10.5px] leading-tight">
        {avancement.etapes.map((e) => (
          <li
            key={e.label}
            className={cn(
              "flex items-center gap-1",
              e.etat === "fait" && "text-foreground",
              e.etat === "en_cours" && "font-semibold text-primary",
              e.etat === "bloque" && "font-semibold text-amber-700 dark:text-amber-300",
              e.etat === "a_venir" && "text-muted-foreground/70",
            )}
          >
            {e.etat === "fait" ? (
              <BadgeCheck className="h-3 w-3 shrink-0" />
            ) : e.etat === "en_cours" ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            ) : e.etat === "bloque" ? (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            ) : (
              <span className="h-2 w-2 shrink-0 rounded-full border border-current" />
            )}
            <span className="truncate" title={e.label}>
              {e.label}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Suivi en direct du robot DCE : étape en cours, depuis quand, lien vers l'exécution. */
function SuiviRobot({ annonce, canEdit }: { annonce: VeilleAnnonceRow; canEdit: boolean }) {
  const demander = useDemanderAnalyseDce();
  // Demande pas encore prise en main par le robot : on regarde où elle en est sur GitHub.
  const pasDemarre =
    annonce.analyse_statut === "a_faire" &&
    !annonce.analyse_run_url &&
    Boolean(annonce.analyse_etape_at) &&
    !(annonce.analyse_etape ?? "").includes("7h17") &&
    !analyseEnAttenteApresEchec(annonce);
  const etatRobot = useEtatRobotDce(pasDemarre);
  if (analyseEnAttenteApresEchec(annonce))
    return <EchecRobot annonce={annonce} canEdit={canEdit} />;
  const diagRobot =
    pasDemarre && annonce.analyse_etape_at && !etatRobot.isLoading
      ? diagnostiquerAttente(annonce.analyse_etape_at, etatRobot.data ?? null)
      : null;
  // Aucune nouvelle du robot depuis 30 min : on ne fait pas croire que ça tourne.
  const diag =
    diagRobot ??
    (analyseEnAttenteDuRobot(annonce)
      ? {
          texte: `En attente du robot${
            annonce.analyse_etape_at
              ? ` depuis ${formatDistanceToNow(new Date(annonce.analyse_etape_at), { locale: fr })}`
              : ""
          } : aucune analyse en cours`,
          url: null,
          alerte: true,
          relancer: true,
        }
      : null);
  const erreurLisible = expliquerErreurRobot(annonce.analyse_etape);
  const etape =
    diag?.texte ??
    erreurLisible ??
    (annonce.analyse_etape ?? VEILLE_ANALYSE_STATUT_LABELS.a_faire) +
      (annonce.analyse_erreur ? ` (dernière erreur : ${annonce.analyse_erreur})` : "");
  const lien = annonce.analyse_run_url ?? diag?.url ?? null;
  const avancement = avancementRobot({
    statut: annonce.analyse_statut,
    etape: annonce.analyse_etape,
    runUrl: annonce.analyse_run_url,
    attente: diagRobot,
  });
  return (
    <>
      <span
        className={cn(
          "inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium",
          diag?.alerte
            ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
            : "bg-muted text-muted-foreground",
        )}
      >
        {diag?.alerte ? (
          <AlertTriangle className="h-3 w-3 shrink-0" />
        ) : (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]" title={etape}>
          {etape}
        </span>
        {annonce.analyse_etape_at && !diag ? (
          <span className="opacity-70">
            ·{" "}
            {formatDistanceToNow(new Date(annonce.analyse_etape_at), {
              addSuffix: true,
              locale: fr,
            })}
          </span>
        ) : null}
        {lien ? (
          <a
            href={lien}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-primary hover:underline"
          >
            journal du robot
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
        {diag?.relancer && canEdit ? (
          <Button
            size="sm"
            variant="secondary"
            className="ml-1 h-6 px-2 text-[11px]"
            disabled={demander.isPending}
            onClick={() =>
              demander.mutate(annonce.id, {
                onSuccess: (res) =>
                  toast.success(
                    res.lance ? "Robot relancé" : "Relance demandée pour le prochain passage",
                  ),
                onError: (e: unknown) =>
                  toast.error(e instanceof Error ? e.message : "Relance impossible"),
              })
            }
          >
            {demander.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            Relancer
          </Button>
        ) : null}
      </span>
      <BarreAvancement avancement={avancement} />
    </>
  );
}

/** Bouton « Analyser le DCE » : l'analyse n'est lancée que sur demande. */
function BoutonAnalyse({ annonce, relancer }: { annonce: VeilleAnnonceRow; relancer?: boolean }) {
  const demander = useDemanderAnalyseDce();
  if (annonce.analyse_statut === "a_faire") return null;
  return (
    <Button
      size="sm"
      variant={relancer ? "ghost" : "secondary"}
      className="h-7 text-xs"
      disabled={demander.isPending}
      onClick={() =>
        demander.mutate(annonce.id, {
          onSuccess: (res) =>
            toast.success(
              res.lance
                ? "Analyse lancée : résultat dans quelques minutes"
                : "Robot non lancé (jeton GitHub manquant ou expiré) : l'analyse partira au passage de 8 h",
            ),
          onError: (e: unknown) =>
            toast.error(e instanceof Error ? e.message : "Impossible de lancer l'analyse"),
        })
      }
    >
      {demander.isPending ? (
        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
      ) : (
        <ScanSearch className="mr-1 h-3.5 w-3.5" />
      )}
      {relancer ? "Relancer l'analyse" : "Analyser le DCE"}
    </Button>
  );
}

/** Résultat de l'analyse DCE (visite, certifications) sur une annonce de veille. */
export function VeilleAnalysePanel({
  annonce,
  canEdit,
  defaultOpen = false,
}: {
  annonce: VeilleAnnonceRow;
  canEdit: boolean;
  defaultOpen?: boolean;
}) {
  const [ouvert, setOuvert] = useState(defaultOpen);
  const analyse = annonce.analyse_dce;
  const indices = annonce.avis_indices;

  // Pas encore d'analyse IA : on montre les indices trouvés dans l'avis.
  if (!analyse) {
    const visite = indices?.visite;
    const certifs = indices?.certifications ?? [];
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {annonce.analyse_statut === "a_faire" ? (
          <SuiviRobot annonce={annonce} canEdit={canEdit} />
        ) : null}
        {visite?.mentionnee ? (
          <Puce
            className={
              visite.obligatoire === false ? VISITE_STYLES.facultative : VISITE_STYLES.obligatoire
            }
          >
            <Footprints className="h-3 w-3" />
            {visite.obligatoire === false
              ? "Visite facultative (avis)"
              : visite.obligatoire
                ? "Visite obligatoire (avis)"
                : "Visite mentionnée (avis)"}
          </Puce>
        ) : null}
        {certifs.map((c) => (
          <Puce key={c} className="bg-violet-500/15 text-violet-700 dark:text-violet-300">
            <BadgeCheck className="h-3 w-3" />
            {c}
          </Puce>
        ))}
        {annonce.url_dce ? <LienDce annonce={annonce} /> : null}
        {canEdit ? <BoutonAnalyse annonce={annonce} /> : null}
      </div>
    );
  }

  const fichiers = (annonce.dce_fichiers ?? []) as VeilleDceFichier[];
  return (
    <Collapsible open={ouvert} onOpenChange={setOuvert} className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {annonce.analyse_statut === "a_faire" ? (
          <SuiviRobot annonce={annonce} canEdit={canEdit} />
        ) : null}
        <Puce className={VISITE_STYLES[analyse.visite.exigee]}>
          <Footprints className="h-3 w-3" />
          {VISITE_LABELS[analyse.visite.exigee]}
          {analyse.visite.dates.length ? ` · ${analyse.visite.dates.join(", ")}` : ""}
        </Puce>
        {analyse.certifications.length === 0 ? (
          <Puce className="bg-muted text-muted-foreground">Aucune certification exigée</Puce>
        ) : (
          analyse.certifications.map((c) => (
            <Puce
              key={c.nom}
              className={
                c.exigence === "obligatoire"
                  ? "bg-violet-500/15 text-violet-700 dark:text-violet-300"
                  : "bg-muted text-muted-foreground"
              }
            >
              <BadgeCheck className="h-3 w-3" />
              {c.nom} {EXIGENCE_LABELS[c.exigence]}
            </Puce>
          ))
        )}
        {analyse.points_attention.length ? (
          <Puce className="bg-red-500/10 text-red-700 dark:text-red-300">
            <AlertTriangle className="h-3 w-3" />
            {analyse.points_attention.length} point(s) d&apos;attention
          </Puce>
        ) : null}
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
          >
            {ouvert ? "Masquer" : "Détail"}
            <ChevronDown className={cn("h-3 w-3 transition-transform", ouvert && "rotate-180")} />
          </button>
        </CollapsibleTrigger>
      </div>

      <CollapsibleContent>
        <div className="mt-2 space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs">
          <p className="text-[11px] text-muted-foreground">
            {VEILLE_ANALYSE_STATUT_LABELS[annonce.analyse_statut]}
            {analyse.documents_analyses?.length
              ? ` · ${analyse.documents_analyses.join(", ")}`
              : ""}
            {analyse.usage
              ? ` · ${analyse.usage.modele.replace("claude-", "").replace(/-(\d)-(\d)$/, " $1.$2")} · ${(
                  analyse.usage.entree / 1000
                ).toFixed(0)} k jetons · ≈ ${analyse.usage.cout_usd.toLocaleString("fr-FR", {
                  maximumFractionDigits: 2,
                })} $`
              : ""}
            {annonce.analyse_erreur && annonce.analyse_statut !== "termine"
              ? ` (${annonce.analyse_erreur})`
              : ""}
          </p>
          <p className="leading-relaxed text-foreground">{analyse.resume}</p>

          {analyse.visite.exigee !== "non_mentionnee" ? (
            <div>
              <p className="font-semibold">Visite</p>
              <p className="text-muted-foreground">
                {analyse.visite.modalites ?? "Modalités non précisées"}
                {analyse.visite.source ? ` · ${analyse.visite.source}` : ""}
              </p>
            </div>
          ) : null}

          {analyse.certifications.length ? (
            <div>
              <p className="font-semibold">Certifications / qualifications</p>
              <ul className="list-disc pl-4 text-muted-foreground">
                {analyse.certifications.map((c) => (
                  <li key={c.nom}>
                    <span className="text-foreground">{c.nom}</span> ({EXIGENCE_LABELS[c.exigence]})
                    {c.detail ? ` · ${c.detail}` : ""}
                    {c.source ? ` [${c.source}]` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {analyse.autres_exigences.length ? (
            <div>
              <p className="font-semibold">Autres exigences</p>
              <ul className="list-disc pl-4 text-muted-foreground">
                {analyse.autres_exigences.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {analyse.points_attention.length ? (
            <div>
              <p className="font-semibold">Points d&apos;attention</p>
              <ul className="list-disc pl-4 text-muted-foreground">
                {analyse.points_attention.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {analyse.date_limite_questions ? (
            <p className="text-muted-foreground">
              Questions jusqu&apos;au{" "}
              <span className="text-foreground">{analyse.date_limite_questions}</span>
            </p>
          ) : null}

          {fichiers.length || annonce.url_dce || canEdit ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {fichiers.map((f) => (
                <Button
                  key={f.path}
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => void ouvrirPiece(f)}
                >
                  <FileText className="mr-1 h-3.5 w-3.5" />
                  {f.nom}
                </Button>
              ))}
              {annonce.url_dce ? <LienDce annonce={annonce} /> : null}
              {canEdit ? <BoutonAnalyse annonce={annonce} relancer /> : null}
            </div>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function LienDce({ annonce }: { annonce: VeilleAnnonceRow }) {
  return (
    <a
      href={annonce.url_dce ?? undefined}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
    >
      <FolderOpen className="h-3 w-3" />
      DCE{annonce.plateforme ? ` (${PLATEFORME_LABELS[annonce.plateforme]})` : ""}
    </a>
  );
}
