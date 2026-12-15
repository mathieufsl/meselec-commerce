import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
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
 * suivi chiffreur / visite / certifs), modifiable directement, enregistré aussitôt.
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
        <Field icon={UserRound} label="Chiffreur" alert={aAttribuer}>
          <AutoSaveInput
            value={ao.chiffreur}
            disabled={!canEdit}
            placeholder="À attribuer"
            list="ao-fiche-chiffreurs"
            onSave={(v) => save({ chiffreur: v })}
          />
          <datalist id="ao-fiche-chiffreurs">
            {chiffreurs.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field icon={Layers} label="Lot(s) pour nous">
          <AutoSaveInput
            multiline
            value={ao.lots_pour_nous}
            disabled={!canEdit}
            placeholder="À préciser"
            onSave={(v) => save({ lots_pour_nous: v })}
          />
        </Field>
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
          <AutoSaveInput
            multiline
            className="mt-2"
            value={ao.visite_note}
            disabled={!canEdit}
            placeholder="Date, contact pour le RDV, attestation…"
            onSave={(v) => save({ visite_note: v })}
          />
          <ContactButtons {...visiteContacts} />
        </Field>
        <Field icon={ShieldCheck} label="Certifs / qualifs exigées" alert={ao.certifs_alerte} last>
          <AutoSaveInput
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
  last?: boolean;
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

/** Champ enregistré à la sortie (ou Entrée pour une ligne), comme une cellule du tableau. */
function AutoSaveInput({
  value,
  disabled,
  placeholder,
  multiline,
  list,
  className,
  onSave,
}: {
  value: string | null | undefined;
  disabled: boolean;
  placeholder: string;
  multiline?: boolean;
  list?: string;
  className?: string;
  onSave: (v: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(value ?? "");
  }, [value, focused]);

  function commit() {
    setFocused(false);
    const next = draft.trim();
    if (next !== (value ?? "").trim()) void onSave(next || null);
  }

  const cls = cn(
    "w-full rounded-lg border border-border/60 bg-muted/40 px-2.5 py-2 text-[15px] leading-snug outline-none placeholder:italic placeholder:text-muted-foreground/70 focus:border-primary focus:bg-background disabled:opacity-70",
    className,
  );

  return multiline ? (
    <textarea
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      rows={Math.min(6, Math.max(2, draft.split("\n").length))}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      className={cn(cls, "resize-none")}
    />
  ) : (
    <input
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      list={list}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className={cls}
    />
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
