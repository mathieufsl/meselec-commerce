import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { euroK } from "@/finance/components/treso/Flottaison";
import { EcheanciersEditor } from "@/finance/components/treso/EcheanciersEditor";
import { classifyClient, clientAffacture, type ProjectionStats } from "@/finance/lib/treso/engine";
import { TYPE_CLIENT_LABEL, type TresoReglages, type TypeClient } from "@/finance/lib/treso/types";

function NumField({
  label,
  value,
  onChange,
  suffix,
  pct,
  step,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  pct?: boolean;
  step?: number;
  hint?: string;
}) {
  const shown = pct ? Math.round(value * 10000) / 100 : value;
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          step={step ?? (pct ? 0.1 : 1)}
          className="pr-10 tabular-nums"
          value={Number.isFinite(shown) ? shown : 0}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(pct ? n / 100 : n);
          }}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {pct ? "%" : suffix}
        </span>
      </div>
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const NAV = [
  { id: "reglages-treso", label: "Tréso" },
  { id: "reglages-reserve", label: "Réserve" },
  { id: "reglages-encaissements", label: "Encaissements" },
  { id: "reglages-echeanciers", label: "Échéanciers" },
  { id: "reglages-factor", label: "Factor" },
  { id: "reglages-clients", label: "Clients" },
] as const;

function Section({
  title,
  children,
  description,
  id,
}: {
  title: string;
  children: React.ReactNode;
  description?: string;
  id?: string;
}) {
  return (
    <section id={id} className="scroll-mt-14 space-y-2.5 border-b border-border/60 px-4 py-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

export function ReglagesPanel({
  open,
  onClose,
  codes,
  code,
  onCodeChange,
  reglages,
  onChange,
  stats,
  clients,
  side,
  today,
  detteDeclaree,
  focus,
}: {
  open: boolean;
  onClose: () => void;
  codes: string[];
  code: string;
  onCodeChange: (c: string) => void;
  reglages: TresoReglages;
  onChange: (patch: Partial<TresoReglages>) => void;
  stats: ProjectionStats | null;
  clients: Array<{ name: string; ca: number }>;
  side: "right" | "bottom";
  today: string;
  detteDeclaree: Array<{ organism: string; amount: number }>;
  /** Section à montrer à l'ouverture. */
  focus?: "echeanciers" | null;
}) {
  const r = reglages;
  useEffect(() => {
    if (!open || !focus) return;
    const t = window.setTimeout(
      () => document.getElementById(`reglages-${focus}`)?.scrollIntoView({ block: "start" }),
      150,
    );
    return () => window.clearTimeout(t);
  }, [open, focus]);
  const [q, setQ] = useState("");
  const filtered = useMemo(
    () => clients.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60),
    [clients, q],
  );
  const coutTotal =
    r.affacturageCommission + (r.affacturageFraisFixes > 0 ? r.affacturageFraisFixes / 10_000 : 0);

  function goTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={side}
        className={cn(
          "flex flex-col overflow-hidden p-0",
          side === "bottom" ? "max-h-[88dvh] rounded-t-2xl" : "w-full sm:max-w-lg",
        )}
      >
        <SheetHeader className="shrink-0 border-b border-border/60 px-4 py-3 text-left">
          <SheetTitle>Réglages trésorerie</SheetTitle>
          <SheetDescription>
            Règles métier appliquées automatiquement aux flux Pennylane et saisis.
          </SheetDescription>
          {codes.length > 1 ? (
            <div className="flex flex-wrap gap-1 pt-1">
              {codes.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onCodeChange(c)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    c === code
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : null}
          <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pt-2">
            {NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => goTo(item.id)}
                className="shrink-0 rounded-full bg-muted/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {item.label}
              </button>
            ))}
          </nav>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <Section id="reglages-treso" title="Trésorerie">
            <NumField
              label="Seuil de confort"
              suffix="€"
              step={1000}
              value={r.seuilConfort}
              onChange={(v) => onChange({ seuilConfort: v })}
            />
          </Section>

          <Section
            id="reglages-reserve"
            title="Compte de réserve"
            description="Compte tampon (ex. Boultame Holding) : mises à l'abri / réinjections exclues des flux, solde ajouté au vôtre."
          >
            {r.reserve ? (
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    Nom dans les libellés bancaires
                  </Label>
                  <Input
                    value={r.reserve.nom}
                    placeholder="ex. Boultame Holding"
                    onChange={(e) => onChange({ reserve: { ...r.reserve!, nom: e.target.value } })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumField
                    label="Solde disponible"
                    suffix="€"
                    step={100}
                    value={r.reserve.solde}
                    onChange={(v) => onChange({ reserve: { ...r.reserve!, solde: v } })}
                  />
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">au</Label>
                    <Input
                      type="date"
                      value={r.reserve.soldeDate}
                      onChange={(e) =>
                        e.target.value &&
                        onChange({ reserve: { ...r.reserve!, soldeDate: e.target.value } })
                      }
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Mis à jour tout seul ensuite : + ce qui y part, − ce qui en revient.
                </p>
                <button
                  type="button"
                  onClick={() => onChange({ reserve: null })}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Retirer le compte de réserve
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onChange({ reserve: { nom: "", solde: 0, soldeDate: today } })}
                className="inline-flex rounded-md border border-dashed border-border px-3 py-2 text-xs font-medium text-primary hover:bg-muted"
              >
                + Déclarer un compte de réserve
              </button>
            )}
          </Section>

          <Section
            id="reglages-encaissements"
            title="Encaissements BTP / banque"
            description="Si la facture n'est pas au factor : date d'encaissement = facture + délai (ou échéance Pennylane)."
          >
            <div className="grid grid-cols-3 gap-2">
              <NumField
                label="Marché public"
                suffix="j"
                value={r.delaiPublicJours}
                onChange={(v) => onChange({ delaiPublicJours: v })}
              />
              <NumField
                label="Privé"
                suffix="j"
                value={r.delaiPriveJours}
                onChange={(v) => onChange({ delaiPriveJours: v })}
              />
              <NumField
                label="Sous-traitance"
                suffix="j"
                value={r.delaiSousTraitanceJours}
                onChange={(v) => onChange({ delaiSousTraitanceJours: v })}
              />
            </div>
            <NumField
              label="Report des factures déjà échues"
              suffix="j"
              value={r.reportRetardJours}
              onChange={(v) => onChange({ reportRetardJours: v })}
              hint="Facture échue : aujourd'hui + ce délai (×2 au-delà de 30 j de retard, ×4 au-delà de 90 j, en hypothèse)."
            />
            <NumField
              label="Écarter les factures en retard de plus de"
              suffix="j"
              value={r.creanceExclusionJours}
              onChange={(v) => onChange({ creanceExclusionJours: v })}
              hint="Créances douteuses ou paiements non lettrés dans Pennylane : retirées du prévisionnel. 0 = tout garder."
            />
            <Toggle
              label="Utiliser l'échéance Pennylane"
              hint="Sinon la règle de délai par type de client s'applique (délais clients des Réglages DAF prioritaires)."
              checked={r.utiliserEcheancePennylane}
              onChange={(v) => onChange({ utiliserEcheancePennylane: v })}
            />
          </Section>

          <Section
            title="Social (paie)"
            description="Dates par défaut. Sur la frise : clic pastille → changez chaque personne individuellement."
          >
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Jour de paie (salaires nets)"
                suffix="j"
                value={r.socialNetJour}
                onChange={(v) =>
                  onChange({ socialNetJour: Math.min(28, Math.max(1, Math.round(v))) })
                }
                hint={r.socialNetMoisSuivant ? "jour du mois suivant" : "jour du mois travaillé"}
              />
              <NumField
                label="Jour des charges sociales"
                suffix="j"
                value={r.socialChargesJour}
                onChange={(v) =>
                  onChange({ socialChargesJour: Math.min(28, Math.max(1, Math.round(v))) })
                }
                hint="jour du mois suivant"
              />
            </div>
            <Toggle
              label="Nets payés le mois suivant"
              hint="Ex. salaires d'octobre versés début novembre."
              checked={r.socialNetMoisSuivant}
              onChange={(v) => onChange({ socialNetMoisSuivant: v })}
            />
          </Section>

          <Section
            id="reglages-echeanciers"
            title="Échéanciers"
            description="Un plan par ligne : montant, en combien de fois, à partir de quand. Arriérés sociaux, comptes courants d'associés, plans de paiement."
          >
            <EcheanciersEditor
              echeanciers={r.echeanciers ?? []}
              onChange={(echeanciers) => onChange({ echeanciers })}
              today={today}
              detteDeclaree={detteDeclaree}
            />
            <Toggle
              label="Comptes courants du pilotage Excel"
              hint="Désactivez pour ne garder que les comptes courants saisis ci-dessus."
              checked={r.ccaDepuisPilotage}
              onChange={(v) => onChange({ ccaDepuisPilotage: v })}
            />
          </Section>

          <Section
            title="Retenue de garantie"
            description="Générée comme flux séparé, libérée à date de facture + délai."
          >
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Taux"
                pct
                value={r.retenueGarantieTaux}
                onChange={(v) => onChange({ retenueGarantieTaux: v })}
              />
              <NumField
                label="Libération"
                suffix="mois"
                value={r.retenueGarantieMois}
                onChange={(v) => onChange({ retenueGarantieMois: v })}
              />
            </div>
            <Toggle
              label="Appliquer à la sous-traitance"
              checked={r.retenueSurSousTraitance}
              onChange={(v) => onChange({ retenueSurSousTraitance: v })}
            />
            <Toggle
              label="Découper aussi les factures Pennylane"
              hint="Désactivé : le reste à payer Pennylane est encaissé tel quel (seuls les petits reliquats sont traités comme retenue)."
              checked={r.retenueSurFacturesPennylane}
              onChange={(v) => onChange({ retenueSurFacturesPennylane: v })}
            />
          </Section>

          <Section
            id="reglages-factor"
            title="Affacturage (factor)"
            description="Règles si la facture est passée au factor, distinct du paiement BTP / banque ci-dessus."
          >
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Plafond de la ligne"
                suffix="€"
                step={10_000}
                value={r.affacturagePlafond}
                onChange={(v) => onChange({ affacturagePlafond: v })}
              />
              <NumField
                label="Seuil d'alerte"
                suffix="€"
                step={10_000}
                value={r.affacturageSeuilAlerte}
                onChange={(v) => onChange({ affacturageSeuilAlerte: v })}
              />
              <NumField
                label="Quotité financée"
                pct
                value={r.affacturageQuotite}
                onChange={(v) => onChange({ affacturageQuotite: v })}
              />
              <NumField
                label="Commission"
                pct
                step={0.05}
                value={r.affacturageCommission}
                onChange={(v) => onChange({ affacturageCommission: v })}
              />
              <NumField
                label="Frais annexes / facture"
                suffix="€"
                value={r.affacturageFraisFixes}
                onChange={(v) => onChange({ affacturageFraisFixes: v })}
              />
              <NumField
                label="Libération de la retenue"
                suffix="j"
                value={r.affacturageLiberationJours}
                onChange={(v) => onChange({ affacturageLiberationJours: v })}
                hint="après le versement du factor"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Versement du factor</Label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
                {(
                  [
                    ["echeance", "À l'échéance"],
                    ["facture", `J+${r.affacturageDelaiJours} après facture`],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onChange({ affacturageVersement: v })}
                    className={cn(
                      "rounded-md py-1.5 text-xs font-medium",
                      r.affacturageVersement === v ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <NumField
                label="Délai après dépôt factor"
                hint="Après « Valider : déposée chez le factor », l'avance est prévue à J+N."
                suffix="j"
                value={r.affacturageDelaiJours}
                onChange={(v) => onChange({ affacturageDelaiJours: v })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Modèles de facture Pennylane = factor
              </Label>
              <Input
                value={(r.modelesFactureFactor ?? []).join(", ")}
                onChange={(e) => {
                  const ids = e.target.value
                    .split(/[,\s;]+/)
                    .map((s) => Number(s.trim()))
                    .filter((n) => Number.isFinite(n) && n > 0)
                    .map((n) => Math.trunc(n));
                  onChange({ modelesFactureFactor: [...new Set(ids)] });
                }}
                placeholder="714536"
                className="h-8 font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Ids `customer_invoice_template` (MESELEC : 714536 = factor, 242372 = banque).
              </p>
            </div>
            <p className="rounded-md bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground tabular-nums">
              Coût tout compris sur une facture de 10 000 € :{" "}
              <b className="text-foreground">{euroK(10_000 * coutTotal)}</b> (
              {(coutTotal * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %), avance
              nette {euroK(10_000 * r.affacturageQuotite - 10_000 * coutTotal)}, retenue{" "}
              {euroK(10_000 * (1 - r.affacturageQuotite))} libérée {r.affacturageLiberationJours} j
              plus tard. Clients affacturés : liste « Types de clients » ci-dessous.
            </p>
          </Section>

          <Section
            title="TVA"
            description="Décaissement mensuel = TVA collectée − TVA déductible des flux du mois."
          >
            <Toggle
              label="Calcul automatique"
              checked={r.tvaAuto}
              onChange={(v) => onChange({ tvaAuto: v })}
            />
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Jour d'échéance"
                suffix="j"
                value={r.tvaJourEcheance}
                onChange={(v) => onChange({ tvaJourEcheance: v })}
              />
              <NumField
                label="Crédit de TVA reporté"
                suffix="€"
                value={r.tvaCreditInitial}
                onChange={(v) => onChange({ tvaCreditInitial: v })}
              />
            </div>
          </Section>

          <Section
            title="Projection d'activité"
            description="Au-delà des factures émises : CA mensuel × saisonnalité réelle, réparti selon le mix clients Pennylane."
          >
            <Toggle
              label="Projeter l'activité (hypothèse)"
              checked={r.projectionActive}
              onChange={(v) => onChange({ projectionActive: v })}
            />
            {stats ? (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-md bg-muted/60 px-2.5 py-2 text-xs tabular-nums">
                <span className="text-muted-foreground">
                  CA HT projeté (
                  {stats.caMensuelSource === "erp"
                    ? `ERP ${stats.caProjeteMonthKey ?? ""}`
                    : stats.caMensuelSource === "reglage"
                      ? "forcé"
                      : stats.caMensuelSource === "historique"
                        ? "moy. 12 mois"
                        : "—"}
                  )
                </span>
                <span className="text-right font-semibold">{euroK(stats.caMensuelHt)}</span>
                <span className="text-muted-foreground">Mix sous-traitance / public / privé</span>
                <span className="text-right font-semibold">
                  {Math.round(stats.mix.sous_traitance * 100)} /{" "}
                  {Math.round(stats.mix.public * 100)} / {Math.round(stats.mix.prive * 100)} %
                </span>
                <span className="text-muted-foreground">
                  Achats / encaissements ({stats.ratioAchatsSource})
                </span>
                <span className="text-right font-semibold">
                  {Math.round(stats.ratioAchats * 100)} %
                </span>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="CA mensuel HT forcé"
                suffix="€"
                step={5000}
                value={r.projectionCaMensuelHt}
                onChange={(v) => onChange({ projectionCaMensuelHt: v })}
                hint="0 = ERP Suivi si dispo, sinon moy. 12 mois"
              />
              <NumField
                label="Ratio achats forcé"
                pct
                value={r.projectionRatioAchats < 0 ? -0.01 : r.projectionRatioAchats}
                onChange={(v) => onChange({ projectionRatioAchats: v < 0 ? -1 : v })}
                hint="-1 % = calculé sur la banque"
              />
            </div>
            {stats?.caMensuelSource === "erp" && stats.caMensuelHt > 0 ? (
              <button
                type="button"
                className="text-left text-[11px] font-medium text-primary hover:underline"
                onClick={() => onChange({ projectionCaMensuelHt: Math.round(stats.caMensuelHt) })}
              >
                Figer le CA ERP ({euroK(stats.caMensuelHt)} HT
                {stats.caProjeteMonthKey ? ` · ${stats.caProjeteMonthKey}` : ""})
              </button>
            ) : null}
            {stats?.caMensuelSource === "historique" ? (
              <p className="text-[11px] text-muted-foreground">
                Pas de CA projeté syncé : dans Suivi Actualiser (ou Valider le mois), puis sync «
                Pilotage chantiers » ici — ou force un CA ci-dessus.
              </p>
            ) : null}
            <NumField
              label="Délai de paiement des achats"
              suffix="j"
              value={r.projectionDelaiAchatsJours}
              onChange={(v) => onChange({ projectionDelaiAchatsJours: v })}
            />
          </Section>

          <Section title="Scénarios">
            <div className="grid grid-cols-3 gap-2">
              <NumField
                label="Pessimiste : retard"
                suffix="j"
                value={r.pessimisteRetardJours}
                onChange={(v) => onChange({ pessimisteRetardJours: v })}
              />
              <NumField
                label="Perte des probables"
                pct
                value={r.pessimistePerteProbablePct}
                onChange={(v) => onChange({ pessimistePerteProbablePct: v })}
              />
              <NumField
                label="Optimiste : avance"
                suffix="j"
                value={r.optimisteAvanceJours}
                onChange={(v) => onChange({ optimisteAvanceJours: v })}
              />
            </div>
          </Section>

          <Section
            id="reglages-clients"
            title="Clients : banque ou factor"
            description="Type (délai BTP/banque) + bascule Factor par client. Classement auto (majors → ST, collectivités → public). Cliquez pour corriger."
          >
            <Input
              placeholder="Rechercher un client…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <ul className="divide-y divide-border/60 rounded-md border border-border/60">
              {filtered.map((c) => {
                const t = classifyClient(c.name, r);
                const forced = Boolean(r.typesClients[c.name]);
                const factor = clientAffacture(c.name, r);
                return (
                  <li key={c.name} className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.name}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {euroK(c.ca)} HT facturés
                      </span>
                    </span>
                    <select
                      className={cn(
                        "h-7 rounded-md border border-input bg-background px-1.5 text-xs",
                        forced && "border-primary text-primary",
                      )}
                      value={t}
                      onChange={(e) =>
                        onChange({
                          typesClients: {
                            ...r.typesClients,
                            [c.name]: e.target.value as TypeClient,
                          },
                        })
                      }
                    >
                      {(Object.keys(TYPE_CLIENT_LABEL) as TypeClient[]).map((k) => (
                        <option key={k} value={k}>
                          {TYPE_CLIENT_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title={
                        factor
                          ? "Passé au factor, cliquer pour BTP/banque"
                          : "BTP/banque, cliquer pour factor"
                      }
                      onClick={() =>
                        onChange({
                          clientsAffactures: { ...r.clientsAffactures, [c.name]: !factor },
                        })
                      }
                      className={cn(
                        "h-7 shrink-0 rounded-md border px-2 text-[11px] font-semibold",
                        factor
                          ? "border-[#7c3aed] bg-[#7c3aed]/10 text-[#7c3aed]"
                          : "border-input text-muted-foreground",
                      )}
                    >
                      {factor ? "Factor" : "Banque"}
                    </button>
                  </li>
                );
              })}
              {!filtered.length ? (
                <li className="px-2.5 py-2 text-xs text-muted-foreground">
                  Aucun client Pennylane.
                </li>
              ) : null}
            </ul>
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
