import { useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Footprints,
  Layers,
  Mail,
  Maximize2,
  Phone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { AO_STATUT_STYLES } from "@/lib/aoStatusStyles";
import { aoAnnonceUrl } from "@/lib/aoAnnonceUrl";
import {
  aoEcheance,
  chiffreurAAttribuer,
  ECHEANCE_TONE,
  extractContacts,
  formatDateLimite,
  formatHeureLimite,
} from "@/lib/aoSuivi";
import { formatEuro } from "@/lib/bpuEngine";
import {
  AO_SECTEUR_LABELS,
  AO_STATUT_LABELS,
  AO_STATUTS,
  AO_VISITE_LABELS,
  type AoVisiteStatut,
  type AppelOffre,
} from "@/lib/commerceTypes";
import { cleanDisplaySeparators } from "@/lib/displayText";
import { useAppelsOffres, useUpsertAppelOffre } from "@/hooks/useCommerceData";
import { useSaveAoSuivi } from "@/hooks/useSaveAoSuivi";
import { cn } from "@/lib/utils";

type Patch = Partial<AppelOffre>;

/**
 * Fiche d'AO sur téléphone : ce qui sert sur le terrain (échéance, accès au dossier,
 * suivi chiffreur / visite / certifs). Les valeurs sont en lecture ; un toucher sur une
 * ligne modifiable (chevron) ouvre un éditeur plein écran, enregistré sur « OK ».
 */
export function AoMobileFiche({
  ao,
  canEdit,
  docCount,
  onShowDocuments,
  onOpenFullPage,
}: {
  ao: AppelOffre;
  canEdit: boolean;
  docCount: number;
  onShowDocuments: () => void;
  onOpenFullPage: () => void;
}) {
  const upsert = useUpsertAppelOffre();
  const { data: allAos = [] } = useAppelsOffres();
  const echeance = aoEcheance(ao);
  const donneur = ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "";
  const annonceUrl = aoAnnonceUrl(ao);
  const secteurs = (ao.ao_secteurs ?? []).map((s) => s.secteur);
  const aAttribuer = chiffreurAAttribuer(ao);

  const chiffreurs = useMemo(() => {
    const set = new Set<string>();
    for (const a of allAos) {
      const c = a.chiffreur?.trim();
      if (c && !c.includes("?")) set.add(c);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }, [allAos]);

  const saveSuivi = useSaveAoSuivi();

  async function save(patch: Patch) {
    // Le statut passe par l'enregistrement habituel (synchro du dossier SharePoint) ;
    // les champs de suivi par l'enregistrement vérifié (pas d'écrasement silencieux).
    if (patch.statut) {
      try {
        await upsert.mutateAsync({ id: ao.id, statut: patch.statut });
      } catch (e) {
        toast.error("Modification non enregistrée", {
          description: e instanceof Error ? e.message : String(e),
        });
      }
      return;
    }
    await saveSuivi(ao, patch);
  }

  const visiteContacts = extractContacts(ao.visite_note);

  return (
    <div className="space-y-4">
      {/* En-tête : échéance, objet, acheteur */}
      <div className="space-y-2.5 rounded-2xl border border-border/50 bg-card p-4 shadow-sm">
        <div
          className={cn(
            "flex items-center justify-between rounded-xl px-3 py-2",
            ECHEANCE_TONE[echeance.tone],
          )}
        >
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide opacity-80">
              Remise des offres
            </p>
            <p className="text-sm font-semibold tabular-nums">
              {ao.date_limite_depot ? formatDateLimite(ao.date_limite_depot) : "Sans date"}
              {ao.heure_limite_depot ? ` à ${formatHeureLimite(ao.heure_limite_depot)}` : ""}
            </p>
          </div>
          {echeance.countdown ? (
            <span className="text-xl font-bold tabular-nums">{echeance.countdown}</span>
          ) : null}
        </div>

        <p className="text-base font-semibold leading-snug">{cleanDisplaySeparators(ao.titre)}</p>
        <p className="text-sm text-muted-foreground">
          {donneur}
          {ao.lieu ? ` (${ao.lieu})` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{ao.reference}</span>
          {secteurs.map((s) => (
            <span key={s} className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
              {AO_SECTEUR_LABELS[s]}
            </span>
          ))}
          {ao.montant_estime ? (
            <span className="ml-auto font-semibold text-foreground">
              {formatEuro(ao.montant_estime, 0)} HT
            </span>
          ) : null}
        </div>
      </div>

      {/* Accès rapides */}
      <div className="grid grid-cols-2 gap-2">
        <QuickAction
          icon={FolderOpen}
          label="Dossier SharePoint"
          href={ao.sharepoint_url ?? undefined}
          disabledLabel="Pas de dossier"
        />
        <QuickAction
          icon={ExternalLink}
          label="Annonce"
          href={annonceUrl ?? undefined}
          disabledLabel="Pas d'annonce"
        />
        <QuickAction
          icon={FileText}
          label={docCount ? `Documents (${docCount})` : "Documents"}
          onClick={onShowDocuments}
        />
        <QuickAction icon={Maximize2} label="Fiche complète" onClick={onOpenFullPage} />
      </div>

      {/* Statut */}
      <Section title="Statut">
        <div className="flex gap-1.5 overflow-x-auto p-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {AO_STATUTS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!canEdit || upsert.isPending}
              onClick={() => s !== ao.statut && void save({ statut: s })}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium",
                s === ao.statut
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-foreground disabled:opacity-60",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  s === ao.statut ? "bg-primary-foreground" : AO_STATUT_STYLES[s].dot,
                )}
              />
              {AO_STATUT_LABELS[s]}
            </button>
          ))}
        </div>
      </Section>

      {/* Suivi */}
      <Section title="Suivi">
        <EditableRow
          icon={UserRound}
          label="Chiffreur"
          alert={aAttribuer}
          value={ao.chiffreur}
          placeholder="À attribuer"
          disabled={!canEdit}
          suggestions={chiffreurs}
          onSave={(v) => save({ chiffreur: v })}
        />
        <EditableRow
          icon={Layers}
          label="Lot(s) pour nous"
          multiline
          value={ao.lots_pour_nous}
          placeholder="À préciser"
          disabled={!canEdit}
          onSave={(v) => save({ lots_pour_nous: v })}
        />
        <Field icon={Footprints} label="Visite">
          <div className="flex flex-wrap gap-1.5">
            {(
              [null, "aucune", "libre", "obligatoire", "faite"] as Array<AoVisiteStatut | null>
            ).map((v) => {
              const on = (ao.visite_statut ?? null) === v;
              return (
                <button
                  key={v ?? "nv"}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => !on && void save({ visite_statut: v })}
                  className={cn(
                    "h-7 rounded-md border px-2.5 text-xs font-medium",
                    on
                      ? v === "obligatoire"
                        ? "border-orange-500/50 bg-orange-500/15 text-orange-700 dark:text-orange-300"
                        : v === "faite"
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {v ? AO_VISITE_LABELS[v] : "Non vérifié"}
                </button>
              );
            })}
          </div>
          <EditableValue
            label="Visite"
            multiline
            className="mt-2"
            value={ao.visite_note}
            disabled={!canEdit}
            placeholder="Ajouter date, contact pour le RDV, attestation…"
            onSave={(v) => save({ visite_note: v })}
          />
          <ContactButtons {...visiteContacts} />
        </Field>
        <Field icon={ShieldCheck} label="Certifs / qualifs exigées" alert={ao.certifs_alerte} last>
          <EditableValue
            label="Certifs / qualifs exigées"
            multiline
            value={ao.certifs_exigees}
            disabled={!canEdit}
            placeholder="Non vérifié"
            onSave={(v) => save({ certifs_exigees: v })}
          />
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void save({ certifs_alerte: !ao.certifs_alerte })}
            className={cn(
              "mt-2 inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium",
              ao.certifs_alerte
                ? "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300"
                : "border-dashed border-border text-muted-foreground",
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {ao.certifs_alerte ? "Certif manquante signalée" : "Signaler une certif manquante"}
          </button>
        </Field>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <div className="overflow-hidden rounded-2xl border border-border/50 bg-card shadow-sm">
        {children}
      </div>
    </div>
  );
}

function Field({
  icon: Icon,
  label,
  alert,
  last,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  alert?: boolean | undefined;
  last?: boolean | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("p-3", !last && "border-b border-border/50", alert && "bg-red-500/10")}>
      <p
        className={cn(
          "mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground",
          alert && "text-red-700 dark:text-red-300",
        )}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
      </p>
      {children}
    </div>
  );
}

/** Ligne de réglage iOS : libellé, valeur en lecture, chevron ; un toucher ouvre l'éditeur. */
function EditableRow({
  icon,
  label,
  alert,
  last,
  ...rest
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  alert?: boolean | undefined;
  last?: boolean;
} & Omit<EditableValueProps, "label">) {
  return (
    <Field icon={icon} label={label} alert={alert} last={last}>
      <EditableValue label={label} {...rest} />
    </Field>
  );
}

type EditableValueProps = {
  label: string;
  value: string | null | undefined;
  disabled: boolean;
  placeholder: string;
  multiline?: boolean;
  suggestions?: string[];
  className?: string;
  onSave: (v: string | null) => Promise<void>;
};

/**
 * Valeur en lecture, en texte normal. Modifiable : chevron à droite et zone de toucher
 * pleine largeur, qui ouvre l'éditeur plein écran. Non modifiable : texte seul.
 */
function EditableValue({
  label,
  value,
  disabled,
  placeholder,
  multiline,
  suggestions,
  className,
  onSave,
}: EditableValueProps) {
  const [open, setOpen] = useState(false);
  const texte = value?.trim() ?? "";
  const contenu = (
    <span
      className={cn(
        "min-w-0 flex-1 whitespace-pre-line text-[16px] leading-snug [overflow-wrap:anywhere]",
        !texte && "text-muted-foreground",
        !texte && !disabled && "text-primary",
      )}
    >
      {texte || (disabled ? "—" : placeholder)}
    </span>
  );
  if (disabled) return <div className={cn("flex", className)}>{contenu}</div>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "-mx-1 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-2 rounded-lg px-1 text-left active:bg-muted/70",
          className,
        )}
      >
        {contenu}
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/60" />
      </button>
      {open ? (
        <FullScreenEditor
          label={label}
          value={texte}
          placeholder={placeholder}
          multiline={multiline}
          suggestions={suggestions}
          onCancel={() => setOpen(false)}
          onDone={(next) => {
            setOpen(false);
            if (next !== texte) void onSave(next || null);
          }}
        />
      ) : null}
    </>
  );
}

/** Éditeur plein écran façon iOS : Annuler · titre · OK, grand champ, clavier ouvert. */
function FullScreenEditor({
  label,
  value,
  placeholder,
  multiline,
  suggestions,
  onCancel,
  onDone,
}: {
  label: string;
  value: string;
  placeholder: string;
  multiline?: boolean | undefined;
  suggestions?: string[] | undefined;
  onCancel: () => void;
  onDone: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const champ = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    // Curseur en fin de texte, clavier ouvert.
    const el = champ.current;
    if (!el) return;
    el.focus();
    const fin = el.value.length;
    el.setSelectionRange(fin, fin);
  }, []);

  const filtre = draft.trim().toLowerCase();
  const proposes = (suggestions ?? []).filter((n) => !filtre || n.toLowerCase().includes(filtre));
  const terminer = (v = draft) => onDone(v.trim());

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => (o ? undefined : onCancel())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="fixed inset-0 z-[80] flex flex-col bg-muted/40 outline-none dark:bg-background"
        >
          <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b bg-background px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={onCancel}
              className="justify-self-start px-2 py-2 text-[17px] text-primary"
            >
              Annuler
            </button>
            <DialogPrimitive.Title className="truncate text-[17px] font-semibold">
              {label}
            </DialogPrimitive.Title>
            <button
              type="button"
              onClick={() => terminer()}
              className="justify-self-end px-2 py-2 text-[17px] font-semibold text-primary"
            >
              OK
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            <div className="overflow-hidden rounded-xl border border-border/50 bg-card">
              {multiline ? (
                <textarea
                  ref={champ}
                  value={draft}
                  placeholder={placeholder}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={8}
                  className="block min-h-[40vh] w-full resize-none bg-transparent p-4 text-[17px] leading-relaxed outline-none placeholder:text-muted-foreground"
                />
              ) : (
                <input
                  ref={champ}
                  value={draft}
                  placeholder={placeholder}
                  enterKeyHint="done"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") terminer();
                  }}
                  className="block h-14 w-full bg-transparent px-4 text-[17px] outline-none placeholder:text-muted-foreground"
                />
              )}
            </div>

            {draft ? (
              <button
                type="button"
                onClick={() => terminer("")}
                className="mt-3 w-full rounded-xl border border-border/50 bg-card py-3 text-[15px] text-destructive"
              >
                Effacer
              </button>
            ) : null}

            {proposes.length ? (
              <div className="mt-5">
                <p className="mb-1.5 px-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Choisir
                </p>
                <ul className="overflow-hidden rounded-xl border border-border/50 bg-card">
                  {proposes.map((n, i) => (
                    <li key={n}>
                      <button
                        type="button"
                        onClick={() => terminer(n)}
                        className={cn(
                          "flex min-h-12 w-full items-center justify-between px-4 text-left text-[17px] active:bg-muted/70",
                          i > 0 && "border-t border-border/50",
                        )}
                      >
                        {n}
                        {n === value ? <Check className="h-5 w-5 text-primary" /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ContactButtons({ phones, emails }: { phones: string[]; emails: string[] }) {
  if (!phones.length && !emails.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {phones.map((p) => (
        <a
          key={p}
          href={`tel:${p.replace(/[\s.-]/g, "")}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground"
        >
          <Phone className="h-3.5 w-3.5" />
          {p}
        </a>
      ))}
      {emails.map((m) => (
        <a
          key={m}
          href={`mailto:${m}`}
          className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-primary/40 px-3 text-xs font-medium text-primary"
        >
          <Mail className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{m}</span>
        </a>
      ))}
    </div>
  );
}

function QuickAction({
  icon: Icon,
  label,
  href,
  onClick,
  disabledLabel,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  href?: string | undefined;
  onClick?: () => void;
  disabledLabel?: string;
}) {
  const cls =
    "flex h-14 items-center gap-2.5 rounded-2xl border border-border/50 bg-card px-3 text-left text-sm font-medium shadow-sm active:bg-muted/60";
  const inner = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 leading-tight">{label}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {inner}
      </button>
    );
  }
  if (!href) {
    return (
      <div className={cn(cls, "text-muted-foreground opacity-60")}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 leading-tight">{disabledLabel ?? label}</span>
      </div>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  );
}
