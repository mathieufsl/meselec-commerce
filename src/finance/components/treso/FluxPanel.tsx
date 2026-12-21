import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { uid } from "@/finance/lib/format";
import {
  addDaysIso,
  fmtJour,
  fmtJourCourt,
  fmtJourSemaine,
  prochainJourOuvre,
} from "@/finance/lib/treso/dates";
import type { ResumePeriode } from "@/finance/lib/treso/resumeJour";
import { euroK } from "@/finance/components/treso/Flottaison";
import { FacturePdfButton } from "@/finance/components/treso/FacturePdfButton";
import { RepartitionPaiement } from "@/finance/components/treso/RepartitionPaiement";
import { estCategorieAchats, estEnveloppeManuel } from "@/finance/lib/treso/enveloppeAchats";
import { estPipelineCaManuel } from "@/finance/lib/treso/pipelineCa";
import {
  CATEGORIES_ENTREE,
  CATEGORIES_SORTIE,
  CATEGORY_BY_ID,
  ORIGINE_LABEL,
  SOURCE_LABEL,
  SOURCE_ORIGINE,
  STATUT_LABEL,
  TYPE_CLIENT_LABEL,
  type FluxCategorie,
  type FluxSource,
  type FluxStatut,
  type PartRepartition,
  type TresoFlux,
  type TresoFluxAjustement,
  type TresoFluxManuel,
  type TypeClient,
} from "@/finance/lib/treso/types";

const QUICK_PRESETS: Array<{
  label: string;
  sens: "entree" | "sortie";
  categorie: FluxCategorie;
  libelle: string;
  tauxTva: number;
}> = [
  {
    label: "Carburant",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "Carburant",
    tauxTva: 0.2,
  },
  { label: "Loyer", sens: "sortie", categorie: "loyer", libelle: "Loyer", tauxTva: 0.2 },
  {
    label: "Sous-traitance",
    sens: "sortie",
    categorie: "sous_traitants",
    libelle: "Sous-traitance",
    tauxTva: 0.2,
  },
  {
    label: "Fournisseur",
    sens: "sortie",
    categorie: "fournisseurs",
    libelle: "",
    tauxTva: 0.2,
  },
  {
    label: "Encaissement",
    sens: "entree",
    categorie: "prive",
    libelle: "",
    tauxTva: 0.2,
  },
];

export type NouveauFluxDraft = {
  societeCode: string;
  /** Date d'échéance (cash) préremplie. */
  date: string;
  sens?: "entree" | "sortie";
  categorie?: FluxCategorie;
  libelle?: string;
  compte?: string;
  tauxTva?: number;
  dateEmission?: string;
  affacture?: boolean;
  /** Défaut « certain » ; « probable » / « hypothese » pour un budget F. */
  statut?: FluxStatut;
};

export type PanelTarget =
  | ({ kind: "nouveau" } & NouveauFluxDraft)
  | {
      kind: "manuel";
      manuel: TresoFluxManuel;
      /** Reliquat après consommation DA / factures (si ligne enveloppe). */
      enveloppe?: TresoFlux["enveloppe"];
      /** Reliquat après CA projeté / factures (si encaissement pipeline). */
      pipeline?: TresoFlux["pipeline"];
    }
  | { kind: "calcule"; flux: TresoFlux[]; ajustement?: TresoFluxAjustement | undefined }
  | {
      kind: "ca_projete";
      societeCode: string;
      projectId: string;
      monthKey: string;
      label: string;
      client: string;
      statut: string;
      secteur: string | null;
      caProjeteMoisHt: number;
      caRealiseMoisHt: number;
      resteAFacturerHt: number | null;
      /** Factor effectif (override / client / ERP). */
      affacture: boolean;
      /** true si le flag vient d'un override chantier. */
      affactureOverride: boolean;
      /** Date d'encaissement affichée (override ou calculée). */
      dateEncaissement: string;
      dateCalculee: string;
      erpFactorable: boolean | null;
      flux: TresoFlux[];
    }
  | { kind: "fiabilite" };

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** Champ montant DSN : brouillon local, commit au blur pour ne pas faire disparaître le flux. */
function MontantChargeInput({
  value,
  estime,
  onCommit,
  onReset,
}: {
  value: number;
  estime: number | undefined;
  onCommit: (montant: number | undefined) => void;
  onReset: () => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  return (
    <Field label="Montant TTC (total DSN)">
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          step="0.01"
          min={0}
          className="h-9 flex-1 tabular-nums"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const v = Number(String(draft).replace(",", "."));
            if (!Number.isFinite(v) || v <= 0) {
              setDraft(String(value));
              return;
            }
            onCommit(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        {estime != null ? (
          <button
            type="button"
            className={shiftBtnClass}
            onClick={onReset}
            title="Revenir à l'estimation"
            aria-label="Revenir à l'estimation"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {estime != null
          ? `Estimation : ${fmtEur(estime)} — ↺ restaure l'estimation.`
          : "Estimation automatique tant que la DSN n'est pas connue. Saisir le total réel ici."}
      </p>
    </Field>
  );
}

function OrigineBadge({
  source,
  saisi,
  className,
}: {
  source: FluxSource;
  /** Montant saisi à la main (ex. total DSN) → badge « Saisie manuelle ». */
  saisi?: boolean;
  className?: string;
}) {
  const origine = saisi ? "manuel" : SOURCE_ORIGINE[source];
  const tone =
    origine === "reel"
      ? "border-success/40 bg-success/10 text-success"
      : origine === "erp"
        ? "border-primary/30 bg-primary/5 text-primary"
        : origine === "estime"
          ? "border-warning/40 bg-warning/10 text-warning"
          : "border-border bg-muted text-muted-foreground";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold",
        tone,
        className,
      )}
    >
      {ORIGINE_LABEL[origine]}
    </span>
  );
}

export type Reinjection = { nom: string; codes: string[] };

/** Flux payé en plusieurs fois : parts enregistrées et montant complet. */
export type RepartitionFlux = {
  parts: PartRepartition[] | null;
  total: number;
  today: string;
  onSave: (parts: PartRepartition[] | null) => void;
};

function ResumeJour({
  resume,
  seuil,
  current,
  onOpenFlux,
  reinjection,
}: {
  resume: ResumePeriode;
  seuil: number;
  current: TresoFlux[];
  onOpenFlux: (list: TresoFlux[]) => void;
  reinjection?: Reinjection | null | undefined;
}) {
  const jour = resume.debut === resume.fin;
  const currentIds = new Set(current.map((f) => f.id));
  const isCurrent = (list: TresoFlux[]) =>
    list.length === currentIds.size && list.every((f) => currentIds.has(f.id));
  const hors = current.filter((f) => f.date < resume.debut || f.date > resume.fin).length;
  const titre = jour
    ? fmtJourSemaine(resume.debut)
    : `Du ${
        resume.debut.slice(0, 4) === resume.fin.slice(0, 4)
          ? fmtJourCourt(resume.debut)
          : fmtJour(resume.debut)
      } au ${fmtJour(resume.fin)}`;
  const s = resume.soldeFin;
  // Goutte-à-goutte : la réserve renvoie le montant des paiements prévus.
  const aReinjecter = reinjection
    ? resume.flux
        .filter(
          (f) =>
            f.sens === "sortie" &&
            f.statut !== "realise" &&
            reinjection.codes.includes(f.societeCode),
        )
        .reduce((t, f) => t + f.montant, 0)
    : 0;
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${euroK(Math.abs(n))}`;

  return (
    <div className="space-y-2 border-b border-border/60 px-4 py-2.5">
      <div className="flex items-baseline gap-2">
        <p className="min-w-0 flex-1 truncate text-xs font-semibold">{titre}</p>
        {resume.flux.length && !isCurrent(resume.flux) ? (
          <button
            type="button"
            className="shrink-0 text-[11px] font-medium text-primary hover:underline"
            onClick={() => onOpenFlux(resume.flux)}
          >
            {jour ? "Tout le jour" : "Toute la période"} ({resume.flux.length})
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg bg-muted/60 p-2.5 tabular-nums [&>div]:min-w-0">
        <div>
          <p className="text-[11px] text-muted-foreground">Encaissements</p>
          <p
            className={cn(
              "truncate text-sm font-bold",
              resume.entrees ? "text-success" : "text-muted-foreground",
            )}
          >
            {signed(resume.entrees)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">Décaissements</p>
          <p
            className={cn(
              "truncate text-sm font-bold",
              resume.sorties ? "text-error" : "text-muted-foreground",
            )}
          >
            {signed(-resume.sorties)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">
            {jour ? "Net du jour" : "Net de la période"}
          </p>
          <p
            className={cn(
              "truncate text-sm font-semibold",
              resume.net > 0 ? "text-success" : resume.net < 0 ? "text-error" : "",
            )}
          >
            {signed(resume.net)}
          </p>
        </div>
        {s != null ? (
          <div title={`Seuil de confort : ${euroK(seuil)}`}>
            <p className="text-[11px] text-muted-foreground">
              {jour ? "Solde fin de journée" : "Solde fin de période"}
            </p>
            <p
              className={cn(
                "truncate text-sm font-semibold",
                s < seuil ? "text-error" : s < seuil * 2 ? "text-warning" : "",
              )}
            >
              {euroK(s)}
            </p>
          </div>
        ) : null}
      </div>
      {aReinjecter > 0.5 ? (
        <p className="flex items-baseline justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs">
          <span>
            À faire venir de <span className="font-medium">{reinjection!.nom}</span>
            {jour ? "" : " sur la période"}
          </span>
          <span className="font-semibold tabular-nums">{euroK(aReinjecter)}</span>
        </p>
      ) : null}
      {resume.categories.length ? (
        <div className="flex flex-wrap gap-1">
          {resume.categories.map((c) => (
            <button
              key={`${c.sens}|${c.categorie}`}
              type="button"
              onClick={() => onOpenFlux(c.flux)}
              title={`${c.flux.length} flux`}
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                isCurrent(c.flux)
                  ? "border-foreground/40 bg-muted font-semibold"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: CATEGORY_BY_ID[c.categorie]?.color }}
              />
              <span className="truncate">{CATEGORY_BY_ID[c.categorie]?.label ?? c.categorie}</span>
              <span
                className={cn(
                  "shrink-0 font-semibold tabular-nums",
                  c.sens === "entree" ? "text-success" : "text-error",
                )}
              >
                {signed(c.sens === "entree" ? c.montant : -c.montant)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {jour ? "Plus aucun flux ce jour-là." : "Aucun flux sur la période."}
        </p>
      )}
      {hors ? (
        <p className="text-[11px] text-muted-foreground">
          {hors === current.length
            ? current.length > 1
              ? "Ces lignes ont été décalées"
              : "Ce flux a été décalé"
            : `${hors} ligne${hors > 1 ? "s" : ""} décalée${hors > 1 ? "s" : ""}`}{" "}
          hors {jour ? "de ce jour" : "de la période"} : le résumé ne les compte plus.
        </p>
      ) : null}
    </div>
  );
}

export function FluxPanel({
  target,
  societes,
  side,
  onClose,
  onSaveManuel,
  onDeleteManuel,
  onAjuster,
  onOpenFlux,
  onRetour,
  onRetourListe,
  onNouveauDepuisListe,
  /** true = garder la liste même pour 0/1 flux (clic case F grille). */
  preferListe = false,
  resume,
  seuil = 0,
  fiabilite,
  reinjection,
  repartitionDe,
  enveloppes,
  onSetEnveloppe,
  onSetHorsEnveloppe,
  onPatchCaProjete,
}: {
  target: PanelTarget | null;
  societes: string[];
  /** `dock` = colonne de page ; `overlay` = tiroir par-dessus (vue liste) ; `bottom` = mobile. */
  side: "dock" | "overlay" | "bottom";
  onClose: () => void;
  onSaveManuel: (m: TresoFluxManuel) => void;
  onDeleteManuel: (m: TresoFluxManuel) => void;
  onAjuster: (
    societeCode: string,
    refId: string,
    patch: Partial<TresoFluxAjustement> | null,
  ) => void;
  /** Rouvre le panneau sur un sous-ensemble de flux (ex. un clic sur une ligne d'un groupe). */
  onOpenFlux: (list: TresoFlux[]) => void;
  /** Revient à l'écran précédent du panneau (la liste d'où le flux a été ouvert). */
  onRetour?: (() => void) | undefined;
  /** Après un masquage ou une suppression : revient à la liste, sans la ligne retirée. */
  onRetourListe: (editId: string) => void;
  /** « + » depuis une liste (grille / roster) : ouvre un nouveau flux prérempli. */
  onNouveauDepuisListe?: ((from: TresoFlux[]) => void) | undefined;
  preferListe?: boolean;
  /** Encaissements / décaissements du jour (ou de la période) d'où le panneau a été ouvert. */
  resume?: ResumePeriode | null;
  seuil?: number;
  /** Contenu affiché quand le panneau est ouvert sur la fiabilité des données. */
  fiabilite?: React.ReactNode;
  /** Compte de réserve qui renvoie le montant des paiements du jour. */
  reinjection?: Reinjection | null;
  /** Répartition en plusieurs fois du flux affiché seul. */
  repartitionDe?: ((f: TresoFlux) => RepartitionFlux | null) | undefined;
  /** Overrides « ligne = enveloppe budget ». */
  enveloppes?: Record<string, boolean> | undefined;
  onSetEnveloppe?: ((societeCode: string, manuelId: string, value: boolean) => void) | undefined;
  onSetHorsEnveloppe?: ((societeCode: string, fluxId: string, hors: boolean) => void) | undefined;
  /** Paramètres chantier CA projeté (date / factor). */
  onPatchCaProjete?: (
    societeCode: string,
    projectId: string,
    patch: {
      dateEncaissement?: string | null;
      affacture?: boolean | null;
      pipelineMois?: string | null;
      pipelineAccepte?: boolean | null;
      pipelineMontantHt?: number | null;
    },
  ) => void;
}) {
  const resumeNode =
    resume &&
    target &&
    target.kind !== "nouveau" &&
    target.kind !== "fiabilite" &&
    target.kind !== "ca_projete" ? (
      <ResumeJour
        resume={resume}
        seuil={seuil}
        current={target.kind === "calcule" ? target.flux : []}
        onOpenFlux={onOpenFlux}
        reinjection={reinjection}
      />
    ) : null;
  const boutonRetour = onRetour ? (
    <button
      type="button"
      onClick={onRetour}
      className="inline-flex items-center gap-1 self-start px-4 pt-3 text-xs font-medium text-primary hover:underline"
    >
      <ChevronLeft className="h-3.5 w-3.5" />
      Retour
    </button>
  ) : null;
  const contenu =
    target?.kind === "fiabilite" ? (
      fiabilite
    ) : target?.kind === "ca_projete" ? (
      <CaProjeteForm
        target={target}
        onOpenFlux={onOpenFlux}
        {...(onPatchCaProjete ? { onPatch: onPatchCaProjete } : {})}
      />
    ) : target?.kind === "calcule" ? (
      <CalculeForm
        target={target}
        resume={resumeNode}
        onAjuster={onAjuster}
        onRetourListe={onRetourListe}
        onOpenFlux={onOpenFlux}
        onNouveau={onNouveauDepuisListe ? () => onNouveauDepuisListe(target.flux) : undefined}
        preferListe={preferListe}
        repartitionDe={repartitionDe}
        onSetHorsEnveloppe={onSetHorsEnveloppe}
      />
    ) : target ? (
      <ManuelForm
        key={
          target.kind === "manuel" ? target.manuel.id : `new-${target.date}-${target.compte ?? ""}`
        }
        initial={
          target.kind === "manuel"
            ? target.manuel
            : {
                id: uid(),
                societeCode: target.societeCode,
                sens: target.sens ?? "sortie",
                categorie:
                  target.categorie ?? (target.sens === "entree" ? "prive" : "fournisseurs"),
                libelle: target.libelle ?? "",
                compte: target.compte,
                montantHt: 0,
                tauxTva: target.tauxTva ?? 0.2,
                date: target.date,
                dateEmission: target.dateEmission,
                recurrence: "ponctuel",
                statut: target.statut ?? "certain",
                affacture: target.affacture,
              }
        }
        isNew={target.kind === "nouveau"}
        resume={resumeNode}
        societes={societes}
        enveloppes={enveloppes}
        onSetEnveloppe={onSetEnveloppe}
        enveloppeMeta={target.kind === "manuel" ? target.enveloppe : undefined}
        pipelineMeta={target.kind === "manuel" ? target.pipeline : undefined}
        onSave={(m) => {
          onSaveManuel(m);
          // Depuis une liste (grille / roster) : revenir au détail, sinon fermer.
          if (onRetour) onRetour();
          else onClose();
        }}
        onDelete={
          target.kind === "manuel"
            ? () => {
                onDeleteManuel(target.manuel);
                onRetourListe(target.manuel.id);
              }
            : undefined
        }
      />
    ) : null;

  if (side === "bottom" || side === "overlay") {
    return (
      <Sheet open={target != null} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side={side === "bottom" ? "bottom" : "right"}
          className={
            side === "bottom"
              ? "flex max-h-[min(90dvh,calc(100dvh-3.5rem))] flex-col gap-0 overflow-y-auto overflow-x-hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)]"
              : "flex w-full flex-col gap-0 overflow-y-auto overflow-x-hidden p-0 sm:max-w-[420px]"
          }
        >
          {side === "bottom" ? (
            <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-muted" />
          ) : null}
          {boutonRetour}
          {contenu}
        </SheetContent>
      </Sheet>
    );
  }

  if (!target) return null;
  // Colonne de la page (agenda / frise) : contexte Sheet pour les titres, sans portail.
  return (
    <Sheet open modal={false}>
      <aside
        aria-label="Détail"
        className="relative z-10 flex h-full min-h-0 w-[min(380px,42vw)] shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-border/60 bg-card"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le détail"
          className="absolute right-3 top-3 z-30 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
        {boutonRetour}
        {contenu}
      </aside>
    </Sheet>
  );
}

/**
 * Champ date d'un flux : la date n'est appliquée qu'une fois complète (année à 4 chiffres),
 * pour qu'une saisie au clavier ne déplace pas le flux à chaque chiffre tapé.
 */
function DateFlux({
  value,
  onCommit,
  className,
  title,
}: {
  value: string;
  onCommit: (date: string) => void;
  className?: string;
  title?: string;
}) {
  const [saisie, setSaisie] = useState(value);
  useEffect(() => setSaisie(value), [value]);
  const complete = (d: string) => /^(19|20)\d{2}-\d{2}-\d{2}$/.test(d);
  const valider = () => {
    if (complete(saisie) && saisie !== value) onCommit(saisie);
    else if (!complete(saisie)) setSaisie(value);
  };
  return (
    <Input
      type="date"
      className={className}
      title={title}
      value={saisie}
      onChange={(e) => {
        const d = e.target.value;
        setSaisie(d);
        // Choix au calendrier : appliqué tout de suite. Au clavier : quand l'année est complète.
        if (complete(d) && d !== value) onCommit(d);
      }}
      onBlur={valider}
      onKeyDown={(e) => {
        if (e.key === "Enter") valider();
      }}
    />
  );
}

function ManuelForm({
  initial,
  isNew,
  resume,
  societes,
  enveloppes,
  onSetEnveloppe,
  enveloppeMeta,
  pipelineMeta,
  onSave,
  onDelete,
}: {
  initial: TresoFluxManuel;
  isNew: boolean;
  resume?: React.ReactNode;
  societes: string[];
  enveloppes?: Record<string, boolean> | undefined;
  onSetEnveloppe?: ((societeCode: string, manuelId: string, value: boolean) => void) | undefined;
  enveloppeMeta?: TresoFlux["enveloppe"];
  pipelineMeta?: TresoFlux["pipeline"];
  onSave: (m: TresoFluxManuel) => void;
  onDelete?: (() => void) | undefined;
}) {
  const [m, setM] = useState(initial);
  useEffect(() => setM(initial), [initial]);
  const set = <K extends keyof TresoFluxManuel>(k: K, v: TresoFluxManuel[K]) =>
    setM((p) => ({ ...p, [k]: v }));
  const cats = m.sens === "entree" ? CATEGORIES_ENTREE : CATEGORIES_SORTIE;
  const isFacture =
    m.sens === "entree" && ["marche_public", "prive", "sous_traitance"].includes(m.categorie);
  const ttc = m.montantHt * (1 + m.tauxTva);
  const [more, setMore] = useState(!isNew || m.recurrence !== "ponctuel" || Boolean(m.chantier));
  const showEnveloppe = m.sens === "sortie" && estCategorieAchats(m.categorie);
  const [enveloppeLocale, setEnveloppeLocale] = useState(() =>
    estEnveloppeManuel(initial, enveloppes),
  );
  useEffect(() => {
    setEnveloppeLocale(estEnveloppeManuel(initial, enveloppes));
  }, [initial, enveloppes]);

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (!m.libelle.trim() || !(m.montantHt > 0)) return;
        const saved = { ...m, libelle: m.libelle.trim() };
        onSave(saved);
        if (showEnveloppe && onSetEnveloppe) {
          onSetEnveloppe(saved.societeCode, saved.id, enveloppeLocale);
        }
      }}
    >
      <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
        <SheetTitle className="pr-6">{isNew ? "Nouveau flux" : "Modifier le flux"}</SheetTitle>
        <SheetDescription>
          {isNew
            ? "Choisissez un modèle, un montant et une date."
            : "Flux manuel enregistré pour l'entité choisie."}
        </SheetDescription>
      </SheetHeader>
      {resume}
      <div className="flex-1 space-y-3.5 px-4 py-4">
        {isNew ? (
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PRESETS.map((p) => {
              const active =
                m.sens === p.sens &&
                m.categorie === p.categorie &&
                (p.libelle ? m.libelle === p.libelle : true) &&
                (p.label !== "Fournisseur" || m.libelle !== "Carburant");
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setM((prev) => ({
                      ...prev,
                      sens: p.sens,
                      categorie: p.categorie,
                      libelle: p.libelle || prev.libelle,
                      tauxTva: p.tauxTva,
                      affacture: p.sens === "entree" ? prev.affacture : undefined,
                      typeClient: p.sens === "entree" ? (prev.typeClient ?? "prive") : undefined,
                    }))
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
          {(["entree", "sortie"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() =>
                setM((p) => ({
                  ...p,
                  sens: s,
                  categorie: s === "entree" ? "prive" : "fournisseurs",
                }))
              }
              className={cn(
                "rounded-md py-1.5 text-sm font-semibold transition-colors",
                m.sens === s
                  ? s === "entree"
                    ? "bg-card text-success shadow-sm"
                    : "bg-card text-error shadow-sm"
                  : "text-muted-foreground",
              )}
            >
              {s === "entree" ? "↑ Entrée" : "↓ Sortie"}
            </button>
          ))}
        </div>

        <Field label="Montant HT (€)">
          <Input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            autoFocus={isNew}
            className="tabular-nums text-base"
            value={m.montantHt || ""}
            onChange={(e) => set("montantHt", Number(e.target.value) || 0)}
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date d'émission">
            <Input
              type="date"
              value={m.dateEmission ?? ""}
              onChange={(e) => set("dateEmission", e.target.value || undefined)}
              title="Date de facture ou d'engagement"
            />
          </Field>
          <Field label={m.sens === "entree" ? "Date d'encaissement" : "Date de décaissement"}>
            <Input
              type="date"
              value={m.date}
              onChange={(e) => set("date", e.target.value)}
              required
              title="Échéance cash sur la frise"
            />
          </Field>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground tabular-nums">
          TTC : {euroK(ttc)}
          {m.compte ? ` · cpt ${m.compte}` : ""}
          {societes.length > 1 ? ` · ${m.societeCode}` : ""}
          {" · "}
          {m.sens === "entree" ? "l'encaissement" : "le décaissement"} positionne le flux
        </p>

        <Field label="Libellé">
          <Input
            value={m.libelle}
            onChange={(e) => set("libelle", e.target.value)}
            placeholder={m.sens === "sortie" ? "ex. Carburant Total" : "ex. Situation n°3"}
            required
          />
        </Field>

        {showEnveloppe ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5">
            <Checkbox
              checked={enveloppeLocale}
              onCheckedChange={(v) => setEnveloppeLocale(v === true)}
              className="mt-0.5"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">Enveloppe budget</span>
              <span className="block text-[11px] text-muted-foreground">
                Les DA et factures du même mois mangent ce montant. Décochez pour un achat précis
                qui s&apos;ajoute au budget.
              </span>
            </span>
          </label>
        ) : null}

        {enveloppeMeta && enveloppeMeta.engage > 0.5 ? (
          <div className="space-y-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs">
            <p className="font-semibold text-foreground">Consommation du mois</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums text-muted-foreground">
              <span>Engagé (DA / factures)</span>
              <span className="text-right font-medium text-foreground">
                {euroK(enveloppeMeta.engageMois)}
              </span>
              <span>Reliquat en tréso</span>
              <span className="text-right font-medium text-foreground">
                {euroK(enveloppeMeta.reste)}
              </span>
              {enveloppeMeta.horsBudget > 0.5 ? (
                <>
                  <span>Hors enveloppe</span>
                  <span className="text-right font-medium text-error">
                    +{euroK(enveloppeMeta.horsBudget)}
                  </span>
                </>
              ) : null}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Le montant saisi ci-dessus est le prévu ; la frise n&apos;affiche que le reliquat.
            </p>
          </div>
        ) : null}

        <Field label="Catégorie">
          <div className="flex flex-wrap gap-1.5">
            {cats.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => set("categorie", c.id as FluxCategorie)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                  m.categorie === c.id
                    ? "border-foreground/40 bg-muted font-semibold"
                    : "border-border text-muted-foreground",
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                {c.label}
              </button>
            ))}
          </div>
        </Field>

        {isFacture ? (
          <div className="space-y-2 rounded-lg border border-border/70 p-3">
            <p className="text-xs font-semibold">Mode d'encaissement</p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
              <button
                type="button"
                onClick={() => set("affacture", false)}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium",
                  !m.affacture ? "bg-card shadow-sm" : "text-muted-foreground",
                )}
              >
                BTP / banque
              </button>
              <button
                type="button"
                onClick={() => set("affacture", true)}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium",
                  m.affacture ? "bg-card text-[#7c3aed] shadow-sm" : "text-muted-foreground",
                )}
              >
                Factor
              </button>
            </div>
            <Field label="Type de client (délai si banque)">
              <select
                className={selectClass}
                value={
                  m.typeClient ??
                  (m.categorie === "marche_public"
                    ? "public"
                    : m.categorie === "sous_traitance"
                      ? "sous_traitance"
                      : "prive")
                }
                onChange={(e) => set("typeClient", e.target.value as TypeClient)}
              >
                {(Object.keys(TYPE_CLIENT_LABEL) as TypeClient[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_CLIENT_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-[11px] text-muted-foreground">
              {m.affacture
                ? "Avance factor selon les règles Réglages (quotité, commission, délai)."
                : "Encaissement à la date saisie (délais public / privé / ST dans Réglages)."}
            </p>
            <Field label="Fiabilité">
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5">
                {(["certain", "probable", "hypothese"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => set("statut", s)}
                    className={cn(
                      "rounded-md py-1.5 text-xs font-medium",
                      m.statut === s ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {STATUT_LABEL[s]}
                  </button>
                ))}
              </div>
            </Field>
            {estPipelineCaManuel(m) ? (
              <p className="text-[11px] text-muted-foreground">
                Pipeline : au sync CA projeté / factures du même mois, ce montant est réduit
                automatiquement (pas de doublon). La projection d&apos;activité est aussi nette de
                cette ligne.
              </p>
            ) : null}
          </div>
        ) : null}

        {pipelineMeta && pipelineMeta.engage > 0.5 ? (
          <div className="space-y-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs">
            <p className="font-semibold text-foreground">Consommation pipeline</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums text-muted-foreground">
              <span>Prévu</span>
              <span className="text-right font-medium text-foreground">
                {euroK(pipelineMeta.prevu)}
              </span>
              <span>Couvert (CA projeté / factures)</span>
              <span className="text-right font-medium text-foreground">
                {euroK(pipelineMeta.engageMois)}
              </span>
              <span>Reliquat en tréso</span>
              <span className="text-right font-medium text-foreground">
                {euroK(pipelineMeta.reste)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Le montant saisi reste le prévu ; la frise n&apos;affiche que le reliquat.
            </p>
          </div>
        ) : null}

        <button
          type="button"
          className="text-xs font-medium text-primary hover:underline"
          onClick={() => setMore((v) => !v)}
        >
          {more ? "Masquer les options" : "Plus d'options (TVA, récurrence, chantier…)"}
        </button>

        {more ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="TVA">
                <select
                  className={selectClass}
                  value={m.tauxTva}
                  onChange={(e) => set("tauxTva", Number(e.target.value))}
                >
                  <option value={0.2}>20 %</option>
                  <option value={0.1}>10 %</option>
                  <option value={0.055}>5,5 %</option>
                  <option value={0}>0 % / autoliq.</option>
                </select>
              </Field>
              <Field label="Entité">
                <select
                  className={selectClass}
                  value={m.societeCode}
                  onChange={(e) => set("societeCode", e.target.value)}
                >
                  {societes.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Récurrence">
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-0.5">
                {(["ponctuel", "mensuel", "trimestriel", "personnalise"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => set("recurrence", r)}
                    className={cn(
                      "rounded-md py-1.5 text-xs font-medium",
                      m.recurrence === r ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {r === "personnalise" ? "Perso." : r.charAt(0).toUpperCase() + r.slice(1)}
                  </button>
                ))}
              </div>
            </Field>
            {m.recurrence !== "ponctuel" ? (
              <div className="grid grid-cols-2 gap-2">
                {m.recurrence === "personnalise" ? (
                  <Field label="Tous les … mois">
                    <Input
                      type="number"
                      min={1}
                      max={24}
                      value={m.recurrenceMois ?? 2}
                      onChange={(e) =>
                        set("recurrenceMois", Math.max(1, Number(e.target.value) || 1))
                      }
                    />
                  </Field>
                ) : null}
                <Field
                  label="Date de fin"
                  className={m.recurrence === "personnalise" ? "" : "col-span-2"}
                >
                  <Input
                    type="date"
                    value={m.recurrenceFin ?? ""}
                    onChange={(e) => set("recurrenceFin", e.target.value || undefined)}
                  />
                </Field>
              </div>
            ) : null}

            <Field label="Chantier / affaire (optionnel)">
              <Input
                value={m.chantier ?? ""}
                onChange={(e) => set("chantier", e.target.value || undefined)}
                placeholder="Code ou nom d'affaire"
              />
            </Field>
          </>
        ) : null}
      </div>
      <div className="sticky bottom-0 flex items-center gap-2 border-t border-border/60 bg-card px-4 py-3">
        {onDelete ? (
          <Button type="button" variant="ghost" className="text-error" onClick={onDelete}>
            <Trash2 className="mr-1.5 h-4 w-4" />
            Supprimer
          </Button>
        ) : null}
        <Button type="submit" className="ml-auto">
          {isNew ? "Ajouter" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}

/** Date native : largeur pleine + icône calendrier non écrasée (Safari/Chrome FR). */
const rosterDateClass =
  "h-8 w-full min-w-0 px-2 text-xs tabular-nums [&::-webkit-calendar-picker-indicator]:ml-auto [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-70 hover:[&::-webkit-calendar-picker-indicator]:opacity-100";

const shiftBtnClass =
  "h-8 shrink-0 rounded-md border border-border/70 bg-background px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-40";

function fmtEur(n: number): string {
  return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

function rosterTitle(list: TresoFlux[]): string {
  const allSocial = list.every((f) => f.source === "social");
  const sameCat = list.every((f) => f.categorie === list[0]!.categorie);
  if (allSocial && sameCat && list[0]!.categorie === "salaires")
    return "Salaires nets par personne";
  if (allSocial && sameCat && list[0]!.categorie === "charges_sociales")
    return "Charges sociales (organismes)";
  if (allSocial) return "Salaires nets et charges sociales";
  if (sameCat) return `${CATEGORY_BY_ID[list[0]!.categorie]?.label ?? "Flux"} : détail`;
  return `${list.length} flux`;
}

/** « Net 10/2026 » / « Charges 10/2026 » pour une ligne sociale. */
function socialTag(f: TresoFlux): string | null {
  if (f.source !== "social") return null;
  const periode = /(\d{2}\/\d{4})\s*$/.exec(f.libelle)?.[1];
  const kind = f.categorie === "salaires" ? "Net" : "Charges";
  return periode ? `${kind} ${periode}` : kind;
}

function shortName(f: TresoFlux): string {
  if (f.tiers) return f.tiers;
  const lib = f.libelle.replace(/\s*[,—–-]\s*(net|charges)\s+\d{2}\/\d{4}\s*$/i, "").trim();
  return lib || f.libelle;
}

function CaProjeteForm({
  target,
  onPatch,
  onOpenFlux,
}: {
  target: Extract<PanelTarget, { kind: "ca_projete" }>;
  onPatch?:
    | ((
        societeCode: string,
        projectId: string,
        patch: {
          dateEncaissement?: string | null;
          affacture?: boolean | null;
          pipelineMois?: string | null;
          pipelineAccepte?: boolean | null;
          pipelineMontantHt?: number | null;
        },
      ) => void)
    | undefined;
  onOpenFlux: (list: TresoFlux[]) => void;
}) {
  const ht = target.caProjeteMoisHt;
  const ttc = Math.round(ht * 1.2 * 100) / 100;
  const patch = (next: {
    dateEncaissement?: string | null;
    affacture?: boolean | null;
    pipelineMois?: string | null;
    pipelineAccepte?: boolean | null;
    pipelineMontantHt?: number | null;
  }) => onPatch?.(target.societeCode, target.projectId, next);

  return (
    <>
      <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
        <SheetTitle className="break-words pr-6">{target.label}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-1.5">
          <span>CA projeté ERP · {target.monthKey}</span>
          {target.client ? <span>· {target.client}</span> : null}
          {target.statut ? (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium">
              {target.statut}
            </span>
          ) : null}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4 px-4 py-4 text-sm">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/60 p-3 tabular-nums">
          <div>
            <p className="text-xs text-muted-foreground">Projeté mois HT</p>
            <p className="font-semibold text-success">
              {ht.toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Encaissement TTC est.</p>
            <p className="font-semibold">
              {ttc.toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
            </p>
          </div>
          {target.resteAFacturerHt != null ? (
            <div className="col-span-2">
              <p className="text-xs text-muted-foreground">Reste à facturer HT</p>
              <p className="font-medium">
                {target.resteAFacturerHt.toLocaleString("fr-FR", {
                  style: "currency",
                  currency: "EUR",
                })}
              </p>
            </div>
          ) : null}
        </div>

        <Field label="Encaissement">
          <div className="inline-flex rounded-md bg-muted p-0.5">
            <button
              type="button"
              className={cn(
                "rounded px-3 py-1.5 text-xs font-medium",
                !target.affacture ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
              onClick={() => patch({ affacture: false })}
            >
              Banque
            </button>
            <button
              type="button"
              className={cn(
                "rounded px-3 py-1.5 text-xs font-medium",
                target.affacture ? "bg-card text-[#7c3aed] shadow-sm" : "text-muted-foreground",
              )}
              onClick={() => patch({ affacture: true })}
            >
              Factor
            </button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {target.affactureOverride
              ? "Override sur cette affaire (prioritaire)."
              : target.client
                ? "Hérité du client — s'applique aussi à ses factures Pennylane."
                : "Non renseigné côté client."}
            {target.erpFactorable != null
              ? target.erpFactorable
                ? " · ERP : factorisable"
                : " · ERP : non factorisable"
              : ""}
          </p>
        </Field>

        <Field label="Date d'encaissement prévue">
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              type="date"
              className="h-9 max-w-[11rem]"
              value={target.dateEncaissement}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                patch({ dateEncaissement: v });
              }}
            />
            <button
              type="button"
              className={shiftBtnClass}
              title="Remettre le délai BTP / factor des réglages"
              onClick={() => patch({ dateEncaissement: null })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Calculée : {fmtJour(target.dateCalculee)}
            {target.dateEncaissement !== target.dateCalculee ? " · date forcée" : ""}
          </p>
        </Field>

        {target.flux.length ? (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Sur la frise</p>
            <ul className="divide-y divide-border/50 rounded-lg border border-border/70">
              {target.flux.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-xs hover:bg-muted/50"
                    onClick={() => onOpenFlux([f])}
                  >
                    <span className="w-16 shrink-0 tabular-nums text-muted-foreground">
                      {fmtJourCourt(f.date)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{f.libelle}</span>
                    <span
                      className={cn(
                        "shrink-0 font-semibold tabular-nums",
                        f.sens === "entree" ? "text-success" : "text-error",
                      )}
                    >
                      {f.sens === "entree" ? "+" : "−"}
                      {euroK(f.montant)}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Aucun flux encore sur la frise pour cette affaire (sync CA projeté ou mois sans
            montant).
          </p>
        )}

        <p className="text-[11px] text-muted-foreground">
          Banque / Factor et la date alimentent directement le prévisionnel trésorerie de cette
          affaire.
        </p>
      </div>
    </>
  );
}

function RosterForm({
  list,
  resume,
  onAjuster,
  onOpenFlux,
  onNouveau,
}: {
  list: TresoFlux[];
  resume?: React.ReactNode;
  onAjuster: (
    societeCode: string,
    refId: string,
    patch: Partial<TresoFluxAjustement> | null,
  ) => void;
  onOpenFlux: (list: TresoFlux[]) => void;
  onNouveau?: (() => void) | undefined;
}) {
  const sorted = useMemo(
    () =>
      [...list].sort(
        (a, b) => b.montant - a.montant || shortName(a).localeCompare(shortName(b), "fr"),
      ),
    [list],
  );
  const total = list.reduce((s, f) => s + (f.sens === "entree" ? f.montant : -f.montant), 0);
  const editable = sorted.filter((f) => f.draggable);
  const sameDate = editable.length > 0 && editable.every((f) => f.date === editable[0]!.date);
  const [bulkDate, setBulkDate] = useState(sameDate ? editable[0]!.date : "");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("fr");
    if (!q) return sorted;
    return sorted.filter((f) => {
      const name = shortName(f).toLocaleLowerCase("fr");
      const lib = f.libelle.toLocaleLowerCase("fr");
      return (
        name.includes(q) ||
        lib.includes(q) ||
        (f.tiers?.toLocaleLowerCase("fr").includes(q) ?? false)
      );
    });
  }, [sorted, query]);

  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const cibles = selection.size ? editable.filter((f) => selection.has(f.id)) : editable;
  const basculer = (id: string) =>
    setSelection((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const applyBulk = (date: string) => {
    if (!date) return;
    for (const f of cibles) onAjuster(f.societeCode, f.id, { date });
  };

  const shiftAll = (days: number) => {
    for (const f of cibles) {
      onAjuster(f.societeCode, f.id, { date: addDaysIso(f.date, days) });
    }
  };

  const joursOuvres = () => {
    for (const f of cibles) {
      onAjuster(f.societeCode, f.id, { date: prochainJourOuvre(f.date) });
    }
  };

  const resetAll = () => {
    for (const f of cibles) {
      if (f.date !== f.dateOrigine) onAjuster(f.societeCode, f.id, { date: undefined });
    }
  };

  const setDate = (f: TresoFlux, date: string) => {
    onAjuster(f.societeCode, f.id, { date });
  };

  const shiftOne = (f: TresoFlux, days: number) => {
    setDate(f, addDaysIso(f.date, days));
  };

  const resetOne = (f: TresoFlux) => {
    onAjuster(f.societeCode, f.id, { date: undefined });
  };

  return (
    <>
      <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
        <div className="flex items-start justify-between gap-2 pr-6">
          <div className="min-w-0">
            <SheetTitle>{rosterTitle(list)}</SheetTitle>
            <SheetDescription>
              {list.length} ligne{list.length > 1 ? "s" : ""} · total {total >= 0 ? "+" : "−"}
              {euroK(Math.abs(total))}
              {query.trim() && filtered.length !== list.length
                ? ` · ${filtered.length} affichée${filtered.length > 1 ? "s" : ""}`
                : ""}
            </SheetDescription>
          </div>
          {onNouveau ? (
            <Button
              type="button"
              size="sm"
              className="h-8 shrink-0 gap-1"
              onClick={onNouveau}
              title="Ajouter une entrée ou une sortie"
            >
              <span className="text-base leading-none">+</span>
              Ajouter
            </Button>
          ) : null}
        </div>
      </SheetHeader>
      {resume}

      <div className="sticky top-0 z-20 space-y-2 border-b border-border/60 bg-card/95 px-4 py-2.5 pr-12 shadow-[0_1px_0_hsl(var(--border)/0.5)] backdrop-blur supports-[backdrop-filter]:bg-card/90">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrer un nom…"
            className="h-8 pl-8 text-sm"
            autoComplete="off"
          />
        </div>
        {editable.length > 1 ? (
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">
              {selection.size
                ? `Décaler les ${cibles.length} lignes cochées`
                : "Tout décaler au même jour"}
            </Label>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="min-w-[8.5rem] flex-1">
                <Input
                  type="date"
                  className={rosterDateClass}
                  value={bulkDate}
                  onChange={(e) => setBulkDate(e.target.value)}
                />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8 shrink-0"
                disabled={!bulkDate}
                onClick={() => applyBulk(bulkDate)}
              >
                Appliquer
              </Button>
              <button
                type="button"
                className={shiftBtnClass}
                onClick={joursOuvres}
                title="Jour ouvré suivant"
              >
                Ouvré+1
              </button>
              <button
                type="button"
                className={shiftBtnClass}
                onClick={() => shiftAll(1)}
                title="+1 jour"
              >
                +1j
              </button>
              <button
                type="button"
                className={shiftBtnClass}
                onClick={() => shiftAll(7)}
                title="+7 jours"
              >
                +7j
              </button>
              <button
                type="button"
                className={shiftBtnClass}
                onClick={resetAll}
                title="Réinitialiser les dates"
                aria-label="Réinitialiser les dates"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <ul className="divide-y divide-border/50">
        {filtered.map((f) => {
          const shifted = f.date !== f.dateOrigine;
          return (
            <li
              key={f.id}
              onClick={() => onOpenFlux([f])}
              className="cursor-pointer px-3 py-3.5 transition-colors hover:bg-muted/50"
            >
              <div className="flex gap-2.5">
                {f.draggable && editable.length > 1 ? (
                  <Checkbox
                    onClick={(e) => e.stopPropagation()}
                    className="mt-1 shrink-0"
                    checked={selection.has(f.id)}
                    onCheckedChange={() => basculer(f.id)}
                    aria-label={`Sélectionner ${shortName(f)}`}
                  />
                ) : null}
                <span
                  className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: CATEGORY_BY_ID[f.categorie]?.color }}
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold leading-snug">{shortName(f)}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {socialTag(f) ? (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white"
                            style={{ background: CATEGORY_BY_ID[f.categorie]?.color }}
                          >
                            {socialTag(f)}
                          </span>
                        ) : null}
                        <OrigineBadge source={f.source} saisi={f.montantOrigine != null} />
                        {shifted ? <span className="font-medium text-primary">décalé</span> : null}
                        {f.paiementPrepare ? (
                          <span
                            className="font-medium text-warning"
                            title="Payée dans Pennylane, mais pas encore débitée en banque"
                          >
                            paiement préparé
                          </span>
                        ) : null}
                        {f.source === "demande_achat" && f.joursRetard ? (
                          <span className="font-medium text-error">facture non reçue</span>
                        ) : null}
                        {f.horsEnveloppe ? (
                          <span className="font-medium text-amber-700 dark:text-amber-300">
                            hors budget
                          </span>
                        ) : null}
                        {f.enveloppe && f.enveloppe.engage > 0.5 ? (
                          <span className="font-medium">reliquat enveloppe</span>
                        ) : null}
                        {f.pipeline && f.pipeline.engage > 0.5 ? (
                          <span className="font-medium">reliquat pipeline</span>
                        ) : null}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 pt-0.5 text-right text-sm font-bold tabular-nums",
                        f.sens === "entree" ? "text-success" : "text-error",
                      )}
                    >
                      {f.sens === "entree" ? "+" : "−"}
                      {euroK(f.montant)}
                    </span>
                    <button
                      type="button"
                      className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Ouvrir le détail"
                      title="Détail"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  {f.draggable ? (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <DateFlux
                        className={rosterDateClass}
                        value={f.date}
                        title={`Date ${f.sens === "entree" ? "d'encaissement" : "de décaissement"}`}
                        onCommit={(d) => setDate(f, d)}
                      />
                      <button
                        type="button"
                        className={shiftBtnClass}
                        onClick={() => shiftOne(f, 1)}
                        title="+1 jour"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        className={shiftBtnClass}
                        onClick={() => shiftOne(f, 7)}
                        title="+7 jours"
                      >
                        +7
                      </button>
                      <button
                        type="button"
                        className={shiftBtnClass}
                        disabled={!shifted}
                        onClick={() => resetOne(f)}
                        title="Date d'origine"
                        aria-label="Réinitialiser la date"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">{fmtJour(f.date)}</p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
        {!filtered.length ? (
          <li className="px-4 py-6 text-center text-sm text-muted-foreground">
            Aucun nom ne correspond à « {query.trim()} ».
          </li>
        ) : null}
      </ul>
      <p className="px-4 py-3 text-xs text-muted-foreground">
        +1 / +7 décalent la date · ↺ revient à la date calculée · flèche = détail / factor.
      </p>
    </>
  );
}

function CalculeForm({
  target,
  resume,
  onAjuster,
  onRetourListe,
  onOpenFlux,
  onNouveau,
  preferListe = false,
  repartitionDe,
  onSetHorsEnveloppe,
}: {
  target: Extract<PanelTarget, { kind: "calcule" }>;
  resume?: React.ReactNode;
  onAjuster: (
    societeCode: string,
    refId: string,
    patch: Partial<TresoFluxAjustement> | null,
  ) => void;
  onNouveau?: (() => void) | undefined;
  preferListe?: boolean;
  onRetourListe: (editId: string) => void;
  onOpenFlux: (list: TresoFlux[]) => void;
  repartitionDe?: ((f: TresoFlux) => RepartitionFlux | null) | undefined;
  onSetHorsEnveloppe?: ((societeCode: string, fluxId: string, hors: boolean) => void) | undefined;
}) {
  const list = target.flux;
  // preferListe (case F grille) : liste même pour 0/1 ligne, bouton Ajouter visible.
  if (!list.length || list.length > 1 || preferListe) {
    if (!list.length) {
      return (
        <>
          <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
            <div className="flex items-start justify-between gap-2 pr-6">
              <div>
                <SheetTitle>Détail du mois</SheetTitle>
                <SheetDescription>
                  Aucun flux prévu ici — ajoutez une entrée ou une sortie.
                </SheetDescription>
              </div>
              {onNouveau ? (
                <Button type="button" size="sm" className="h-8 shrink-0 gap-1" onClick={onNouveau}>
                  <span className="text-base leading-none">+</span>
                  Ajouter
                </Button>
              ) : null}
            </div>
          </SheetHeader>
          {resume}
        </>
      );
    }
    return (
      <RosterForm
        key={`${list[0]!.date}:${list.length}:${list.map((f) => f.id).join(",")}`}
        list={list}
        resume={resume}
        onAjuster={onAjuster}
        onOpenFlux={onOpenFlux}
        onNouveau={onNouveau}
      />
    );
  }
  const single = list[0]!;

  const f = single;
  const adj = target.ajustement;
  const editable = f.draggable;
  const isClient =
    f.source === "facture_client" ||
    (f.source === "projection" && f.sens === "entree") ||
    f.source === "retenue";
  const cats = f.sens === "entree" ? CATEGORIES_ENTREE : CATEGORIES_SORTIE;
  const refId = f.editId;
  const rep = editable ? (repartitionDe?.(f) ?? null) : null;

  return (
    <>
      <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
        <SheetTitle className="break-words pr-6">{f.libelle}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-1.5">
          <OrigineBadge source={f.source} saisi={f.montantOrigine != null} />
          {SOURCE_LABEL[f.source]} · {f.societeCode}
        </SheetDescription>
      </SheetHeader>
      {resume}
      <div className="flex-1 space-y-3.5 px-4 py-4 text-sm">
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3 tabular-nums [&>div]:min-w-0">
          <div>
            <p className="text-xs text-muted-foreground">
              {f.sens === "entree" ? "Encaissement" : "Décaissement"} TTC
            </p>
            <p
              className={cn(
                "text-lg font-bold",
                f.sens === "entree" ? "text-success" : "text-error",
              )}
            >
              {f.sens === "entree" ? "+" : "−"}
              {f.montant.toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
            </p>
            {adj?.montant != null ? (
              <p className="mt-0.5 text-[11px] text-muted-foreground">Montant saisi (DSN)</p>
            ) : null}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Dont TVA</p>
            <p className="text-lg font-semibold">{euroK(f.tva)}</p>
          </div>
          {f.dateFacture ? (
            <div>
              <p className="text-xs text-muted-foreground">Date de facture</p>
              <p className="font-medium">{fmtJour(f.dateFacture)}</p>
            </div>
          ) : null}
          {f.echeance ? (
            <div>
              <p className="text-xs text-muted-foreground">
                {f.source === "demande_achat"
                  ? "Échéance théorique (30 j FDM)"
                  : "Échéance Pennylane"}
              </p>
              <p className={cn("font-medium", f.joursRetard ? "text-error" : "")}>
                {fmtJour(f.echeance)}
                {f.joursRetard ? ` · ${f.joursRetard} j de retard` : ""}
              </p>
            </div>
          ) : null}
          {f.resteDu != null && Math.abs(f.resteDu - f.montant) > 0.5 ? (
            <div>
              <p className="text-xs text-muted-foreground">Reste à payer Pennylane</p>
              <p className="font-medium">{euroK(f.resteDu)}</p>
            </div>
          ) : null}
          {f.tiers ? (
            <div>
              <p className="text-xs text-muted-foreground">Tiers</p>
              <p className="truncate font-medium">{f.tiers}</p>
            </div>
          ) : null}
          {f.financement ? (
            <div className="col-span-2 space-y-0.5">
              <p className="text-xs text-muted-foreground">Avance factor</p>
              <p className="font-medium">
                {fmtEur(f.financement.montant)} avancés le {fmtJour(f.financement.debut)}
                {Math.abs(f.financement.montant - f.montant) > 0.5 ? (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    ({fmtEur(f.montant)} nets de commission)
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                Solde
                {f.financement.quotite != null
                  ? ` de ${Math.round((1 - f.financement.quotite) * 100)} %`
                  : ""}{" "}
                attendu le {fmtJour(f.financement.fin)} · l'avance compte dans l'encours factor
                jusque-là.
              </p>
            </div>
          ) : null}
        </div>

        {f.enveloppe ? (
          <div className="space-y-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs">
            <p className="font-semibold text-foreground">Enveloppe budget achats</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums text-muted-foreground">
              <span>Prévu</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.enveloppe.prevu)}
              </span>
              <span>Engagé (DA / factures)</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.enveloppe.engageMois)}
              </span>
              <span>Reliquat affiché</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.enveloppe.reste)}
              </span>
              {f.enveloppe.horsBudget > 0.5 ? (
                <>
                  <span>Hors enveloppe</span>
                  <span className="text-right font-medium text-error">
                    +{euroK(f.enveloppe.horsBudget)}
                  </span>
                </>
              ) : null}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Les demandes d&apos;achat et factures du mois consomment ce budget. Total sortie ≈{" "}
              {euroK(f.enveloppe.engageMois + f.enveloppe.reste + f.enveloppe.horsBudget)}.
            </p>
          </div>
        ) : null}

        {f.pipeline ? (
          <div className="space-y-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs">
            <p className="font-semibold text-foreground">Pipeline CA (anti-doublon)</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums text-muted-foreground">
              <span>Prévu</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.pipeline.prevu)}
              </span>
              <span>Couvert (CA projeté / factures)</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.pipeline.engageMois)}
              </span>
              <span>Reliquat affiché</span>
              <span className="text-right font-medium text-foreground">
                {euroK(f.pipeline.reste)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Quand le CA projeté ou des factures clients du mois arrivent, elles mangent ce
              montant. La frise ne garde que le reliquat.
            </p>
          </div>
        ) : null}

        {onSetHorsEnveloppe &&
        (f.source === "demande_achat" || f.source === "facture_fournisseur") &&
        estCategorieAchats(f.categorie) ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/70 px-3 py-2.5">
            <Checkbox
              checked={Boolean(f.horsEnveloppe)}
              onCheckedChange={(v) => onSetHorsEnveloppe(f.societeCode, f.id, v === true)}
              className="mt-0.5"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">Hors enveloppe budget</span>
              <span className="block text-[11px] text-muted-foreground">
                Ne mange pas les 30 k prévus : s&apos;ajoute au total du mois.
              </span>
            </span>
          </label>
        ) : null}

        {f.source === "social" && f.categorie === "salaires" ? (
          <p className="text-xs text-muted-foreground">
            Net individuel issu du prévisionnel social.{" "}
            <a href="/finance/postes/social" className="font-medium text-primary hover:underline">
              Éditer la masse salariale →
            </a>
          </p>
        ) : null}

        {f.source === "banque" ? (
          <p className="text-xs text-muted-foreground">
            Mouvement réalisé issu du relevé Pennylane : non modifiable ici.
          </p>
        ) : f.source === "tva" ? (
          <p className="text-xs text-muted-foreground">
            TVA calculée automatiquement (collectée sur les encaissements du mois − déductible sur
            les décaissements), payée le {fmtJour(f.date)}. Paramétrable dans Réglages.
          </p>
        ) : (
          <>
            {editable && f.source === "social" && f.categorie === "charges_sociales" ? (
              <MontantChargeInput
                value={f.montant}
                estime={f.montantOrigine}
                onCommit={(montant) => onAjuster(f.societeCode, f.id, { montant })}
                onReset={() => onAjuster(f.societeCode, f.id, { montant: undefined })}
              />
            ) : null}
            {rep?.parts ? null : editable ? (
              <Field label={`Date ${f.sens === "entree" ? "d'encaissement" : "de décaissement"}`}>
                <div className="flex items-center gap-1.5">
                  <DateFlux
                    className={cn(rosterDateClass, "h-9 flex-1 text-sm")}
                    value={f.date}
                    onCommit={(d) => onAjuster(f.societeCode, f.id, { date: d })}
                  />
                  <button
                    type="button"
                    className={shiftBtnClass}
                    onClick={() => onAjuster(f.societeCode, f.id, { date: addDaysIso(f.date, 1) })}
                    title="+1 jour"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    className={shiftBtnClass}
                    onClick={() => onAjuster(f.societeCode, f.id, { date: addDaysIso(f.date, 7) })}
                    title="+7 jours"
                  >
                    +7
                  </button>
                  {f.date !== f.dateOrigine ? (
                    <button
                      type="button"
                      className={shiftBtnClass}
                      onClick={() => onAjuster(f.societeCode, f.id, { date: undefined })}
                      title="Date calculée"
                      aria-label="Réinitialiser la date"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
                {f.date !== f.dateOrigine ? (
                  <p className="text-xs text-muted-foreground">
                    Date calculée : {fmtJour(f.dateOrigine)}
                  </p>
                ) : null}
                {f.id.endsWith(":gar") ? (
                  <p className="text-xs text-muted-foreground">
                    Solde versé par le factor. Par défaut : délai « Libération de la retenue » après
                    l'avance (Réglages → Affacturage). La date saisie ici ne vaut que pour cette
                    facture.
                  </p>
                ) : f.financement ? (
                  <p className="text-xs text-muted-foreground">
                    Date de l'avance uniquement. Le solde a sa propre ligne « Libération retenue
                    factor », modifiable sur la frise ou dans la liste.
                  </p>
                ) : null}
              </Field>
            ) : null}
            {rep ? (
              <RepartitionPaiement
                total={rep.total}
                parts={rep.parts}
                today={rep.today}
                sens={f.sens}
                onSave={rep.onSave}
              />
            ) : null}
            <Field label="Catégorie">
              <select
                className={selectClass}
                value={f.categorie}
                onChange={(e) =>
                  onAjuster(f.societeCode, refId, { categorie: e.target.value as FluxCategorie })
                }
              >
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            {isClient && f.source !== "retenue" ? (
              <div className="space-y-2 rounded-lg border border-border/70 p-3">
                <p className="text-xs font-semibold">Mode d'encaissement</p>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
                  <button
                    type="button"
                    onClick={() => onAjuster(f.societeCode, refId, { affacture: false })}
                    className={cn(
                      "rounded-md py-1.5 text-xs font-medium",
                      !f.affacture ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    BTP / banque
                  </button>
                  <button
                    type="button"
                    onClick={() => onAjuster(f.societeCode, refId, { affacture: true })}
                    className={cn(
                      "rounded-md py-1.5 text-xs font-medium",
                      f.affacture ? "bg-card text-[#7c3aed] shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    Factor
                  </button>
                </div>
                <Field label="Type de client (délai si banque)">
                  <select
                    className={selectClass}
                    value={f.typeClient ?? "prive"}
                    onChange={(e) =>
                      onAjuster(f.societeCode, refId, {
                        typeClient: e.target.value as TypeClient,
                        date: undefined,
                      })
                    }
                  >
                    {(Object.keys(TYPE_CLIENT_LABEL) as TypeClient[]).map((t) => (
                      <option key={t} value={t}>
                        {TYPE_CLIENT_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className="text-[11px] text-muted-foreground">
                  {f.affacture
                    ? "Avance factor : quotité − commission, encours sur la jauge jusqu'à libération."
                    : "Paiement classique selon le délai public / privé / sous-traitance."}
                </p>
              </div>
            ) : null}
            <Field label="Chantier / affaire">
              <Input
                defaultValue={f.chantier ?? ""}
                onBlur={(e) =>
                  onAjuster(f.societeCode, refId, { chantier: e.target.value || undefined })
                }
              />
            </Field>
          </>
        )}
      </div>
      {f.source !== "banque" && f.source !== "tva" ? (
        <div className="sticky bottom-0 space-y-2 border-t border-border/60 bg-card px-4 py-3">
          {(f.source === "facture_client" ||
            f.source === "facture_fournisseur" ||
            f.source === "retenue" ||
            f.categorie === "affacturage") && (
            <div
              className={cn(
                "grid gap-2",
                f.source === "facture_client" || f.source === "facture_fournisseur"
                  ? "grid-cols-2"
                  : "grid-cols-1",
              )}
            >
              <FacturePdfButton flux={f} className="w-full justify-center" />
              {f.source === "facture_client" || f.source === "facture_fournisseur" ? (
                <Button asChild variant="outline" size="sm" className="w-full justify-center">
                  <a
                    href={
                      f.source === "facture_client"
                        ? "/finance/postes/clients"
                        : "/finance/postes/virements"
                    }
                  >
                    Factures <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </a>
                </Button>
              ) : null}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-error hover:bg-error/10 hover:text-error"
              onClick={() => {
                onAjuster(f.societeCode, refId, { supprime: true });
                onRetourListe(refId);
              }}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Masquer
            </Button>
            {adj ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-muted-foreground"
                onClick={() => onAjuster(f.societeCode, refId, null)}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Réinitialiser
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
