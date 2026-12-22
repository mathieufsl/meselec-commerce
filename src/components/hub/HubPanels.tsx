import { useEffect, useMemo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fr } from "date-fns/locale";
import { formatDistanceToNow, format, parseISO } from "date-fns";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Compass,
  History,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppelsOffres } from "@/hooks/useCommerceData";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { daysUntil } from "@/lib/bpuEngine";
import { formatEuroCompact } from "@/lib/formatEuroCompact";
import { cleanDisplaySeparators } from "@/lib/displayText";
import { listStratPlanVersions, loadStratPlanState } from "@/lib/stratPlanState";
import { CompanySelectionProvider, useCompanySelection } from "@/finance/lib/companySelection";
import { useDafStore } from "@/finance/lib/dafStore";
import { hydrateDafStoresFromCloud } from "@/finance/lib/dafCloudSnapshots";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import { buildDafAlerts } from "@/finance/lib/morningBrief";
import { anomalyBadgeCount } from "@/finance/lib/anomalyDetection";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";

/* ------------------------------------------------------------------ */
/* Briques communes                                                    */
/* ------------------------------------------------------------------ */

type Tone = "default" | "good" | "warn" | "bad";

const TONE_CLASS: Record<Tone, string> = {
  default: "text-foreground",
  good: "text-[color:var(--color-success)]",
  warn: "text-[color:var(--color-warning)]",
  bad: "text-[color:var(--color-error)]",
};

function Panel({
  icon: Icon,
  title,
  href,
  cta,
  children,
}: {
  icon: LucideIcon;
  title: string;
  href: string;
  cta: string;
  children: ReactNode;
}) {
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="h-4 w-4" />
          </span>
          <h2 className="text-base font-semibold">{title}</h2>
        </div>
        <Link
          to={href}
          className="group inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-primary/10"
        >
          {cta}
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4">{children}</div>
    </section>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone = "default",
  href,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  tone?: Tone;
  href?: string | undefined;
}) {
  const body = (
    <>
      <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 truncate text-xl font-semibold tabular-nums tracking-tight",
          TONE_CLASS[tone],
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
    </>
  );
  const cls = "min-w-0 rounded-lg border bg-background/60 px-3 py-2.5";
  return href ? (
    <Link to={href} className={cn(cls, "transition-colors hover:border-primary/50")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function ListTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
      <CheckCircle2 className="h-4 w-4 text-[color:var(--color-success)]" />
      {children}
    </p>
  );
}

function Skeleton() {
  return (
    <div className="grid shrink-0 grid-cols-2 gap-2.5">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-[68px] animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Commerce                                                            */
/* ------------------------------------------------------------------ */

const CLOS = ["gagne", "perdu", "abandonne"];

export function CommerceHubPanel() {
  const { hasModule } = useCommerceAuth();
  const canAo = hasModule("appels_offres");

  return (
    <Panel icon={Briefcase} title="Commerce" href="/commerce" cta="Ouvrir">
      {canAo ? (
        <CommerceAoSummary />
      ) : (
        <p className="text-sm text-muted-foreground">
          Prospection, catalogues BPU, fournisseurs et CE.
        </p>
      )}
    </Panel>
  );
}

function CommerceAoSummary() {
  const { data: aos, isLoading } = useAppelsOffres();

  const s = useMemo(() => {
    const list = aos ?? [];
    const actifs = list.filter((a) => !CLOS.includes(a.statut));
    const aDeposer = actifs
      .map((a) => ({ ao: a, d: daysUntil(a.date_limite_depot) }))
      .filter((x): x is { ao: (typeof list)[number]; d: number } => x.d != null && x.d >= 0)
      .sort((a, b) => a.d - b.d);
    const sous14 = aDeposer.filter((x) => x.d <= 14);
    const gagnes = list.filter((a) => a.statut === "gagne").length;
    const perdus = list.filter((a) => a.statut === "perdu").length;
    const decides = gagnes + perdus;
    return {
      actifs: actifs.length,
      sous14: sous14.length,
      semaine: aDeposer.filter((x) => x.d <= 7).length,
      pipeline: actifs.reduce((sum, a) => sum + (a.montant_estime ?? 0), 0),
      gagnes,
      taux: decides > 0 ? Math.round((gagnes / decides) * 100) : null,
      prochains: aDeposer.slice(0, 6),
    };
  }, [aos]);

  if (isLoading) return <Skeleton />;

  return (
    <>
      <div className="grid shrink-0 grid-cols-2 gap-2.5">
        <Kpi
          label="AO en cours"
          value={String(s.actifs)}
          hint="hors gagnés, perdus, abandonnés"
          href="/commerce/appels-offres"
        />
        <Kpi
          label="À déposer sous 14 j"
          value={String(s.sous14)}
          hint={s.semaine > 0 ? `dont ${s.semaine} cette semaine` : "rien cette semaine"}
          tone={s.semaine > 0 ? "warn" : "default"}
          href="/commerce/appels-offres"
        />
        <Kpi label="Pipeline estimé" value={formatEuroCompact(s.pipeline)} hint="AO en cours" />
        <Kpi
          label="Marchés gagnés"
          value={String(s.gagnes)}
          hint={s.taux != null ? `${s.taux} % des AO tranchés` : undefined}
          tone={s.gagnes > 0 ? "good" : "default"}
        />
      </div>

      <div className="flex min-h-0 flex-col">
        <ListTitle>Prochains dépôts</ListTitle>
        {s.prochains.length === 0 ? (
          <Empty>Aucun dépôt à venir.</Empty>
        ) : (
          <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
            {s.prochains.map(({ ao, d }) => (
              <li key={ao.id}>
                <Link
                  to="/commerce/appels-offres/$aoId"
                  params={{ aoId: ao.id }}
                  className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                >
                  <CalendarClock
                    className={cn(
                      "h-4 w-4 shrink-0",
                      d <= 3 ? "text-[color:var(--color-error)]" : "text-muted-foreground",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {cleanDisplaySeparators(ao.titre)}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 tabular-nums text-xs font-medium",
                      d <= 3 ? "text-[color:var(--color-error)]" : "text-muted-foreground",
                    )}
                  >
                    {d === 0 ? "aujourd'hui" : `J-${d}`}
                    {ao.date_limite_depot
                      ? ` · ${format(parseISO(ao.date_limite_depot), "d MMM", { locale: fr })}`
                      : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Finance                                                             */
/* ------------------------------------------------------------------ */

export function FinanceHubPanel() {
  useEffect(() => {
    void hydrateDafStoresFromCloud().catch(() => {
      /* hors ligne : on garde le local */
    });
  }, []);

  return (
    <CompanySelectionProvider>
      <FinanceSummary />
    </CompanySelectionProvider>
  );
}

function FinanceSummary() {
  const store = useDafStore();
  const { selectionLabel, isConsolidated } = useCompanySelection();
  const { canRead } = useDafPermissions();
  const showTreso = canRead("tresorerie");

  const alerts = useMemo(() => buildDafAlerts(store).filter((a) => a.severity !== "info"), [store]);
  const critiques = alerts.filter((a) => a.severity === "critical").length;
  const anomalies = useMemo(() => anomalyBadgeCount(store), [store]);

  const threshold = store.settings.alertTresoThreshold;
  const cashTone: Tone =
    store.bankBalance < threshold ? "bad" : store.bankBalance < threshold * 2 ? "warn" : "good";
  const lastSync = store.lastSyncAt
    ? formatDistanceToNow(new Date(store.lastSyncAt), { addSuffix: true, locale: fr })
    : "jamais";

  return (
    <Panel icon={Wallet} title="Finance" href="/finance" cta="Ouvrir">
      <div className="grid shrink-0 grid-cols-2 gap-2.5">
        {showTreso ? (
          <Kpi
            label={`Trésorerie · ${selectionLabel}${isConsolidated ? " (groupe)" : ""}`}
            value={formatEuroCompact(store.bankBalance)}
            hint={bankBalanceHint(store.bankRefreshedAt).hint}
            tone={cashTone}
            href="/finance/tresorerie"
          />
        ) : null}
        <Kpi
          label="Alertes"
          value={String(alerts.length)}
          hint={critiques > 0 ? `dont ${critiques} critique(s)` : "aucune critique"}
          tone={critiques > 0 ? "bad" : alerts.length > 0 ? "warn" : "good"}
          href="/finance/situation"
        />
        <Kpi
          label="Anomalies"
          value={String(anomalies)}
          hint="écritures à vérifier"
          tone={anomalies > 0 ? "warn" : "good"}
          href="/finance/situation"
        />
        <Kpi label="Synchro Pennylane" value={lastSync} />
      </div>

      <div className="flex min-h-0 flex-col">
        <ListTitle>À traiter</ListTitle>
        {alerts.length === 0 ? (
          <Empty>Rien d'urgent côté finance.</Empty>
        ) : (
          <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
            {alerts.slice(0, 6).map((a) => (
              <li key={a.id}>
                <Link
                  to={a.href ?? "/finance/situation"}
                  className="flex items-start gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                >
                  <AlertTriangle
                    className={cn(
                      "mt-0.5 h-4 w-4 shrink-0",
                      a.severity === "critical"
                        ? "text-[color:var(--color-error)]"
                        : "text-[color:var(--color-warning)]",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Stratégie                                                           */
/* ------------------------------------------------------------------ */

const KIND_LABEL = { manual: "Manuelle", auto: "Auto (quotidienne)", restore: "Restauration" };

export function StrategieHubPanel() {
  const stateQ = useQuery({ queryKey: ["strat-plan-state"], queryFn: () => loadStratPlanState() });
  const versionsQ = useQuery({
    queryKey: ["strat-plan-versions"],
    queryFn: () => listStratPlanVersions(),
    retry: false,
  });

  const updatedAt = stateQ.data?.remote ? stateQ.data.row.updatedAt : null;
  const versions = versionsQ.data ?? [];
  const manuelles = versions.filter((v) => v.kind === "manual");

  return (
    <Panel icon={Compass} title="Stratégie" href="/strategie" cta="Ouvrir le plan">
      <p className="-mt-1 text-sm text-muted-foreground">
        Plan 2026-2032 : modèle d'équilibre, trajectoire et versions.
      </p>
      {stateQ.isLoading ? (
        <Skeleton />
      ) : (
        <>
          <div className="grid shrink-0 grid-cols-2 gap-2.5">
            <Kpi
              label="Dernière modification"
              value={
                updatedAt
                  ? formatDistanceToNow(updatedAt, { addSuffix: true, locale: fr })
                  : "jamais"
              }
              hint={
                updatedAt ? format(updatedAt, "d MMM yyyy 'à' HH:mm", { locale: fr }) : undefined
              }
            />
            <Kpi
              label="Versions enregistrées"
              value={String(versions.length)}
              hint={`dont ${manuelles.length} figée(s) à la main`}
            />
          </div>

          <div className="flex min-h-0 flex-col">
            <ListTitle>Dernières versions</ListTitle>
            {versions.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
                Aucune version pour l'instant.
              </p>
            ) : (
              <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
                {versions.slice(0, 6).map((v) => (
                  <li key={v.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <History className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{v.label || KIND_LABEL[v.kind]}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {format(v.createdAt, "d MMM", { locale: fr })}
                      {v.createdByName ? ` · ${v.createdByName}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
