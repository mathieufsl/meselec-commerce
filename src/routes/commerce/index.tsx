import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/commerce/AppShell";
import { CommerceKpiBrick } from "@/components/commerce/CommerceKpiBrick";
import { CommerceQuickAction } from "@/components/commerce/CommerceQuickAction";
import { useAppelsOffres } from "@/hooks/useCommerceData";
import { daysUntil, formatEuro } from "@/lib/bpuEngine";
import { formatHeureLimite } from "@/lib/aoSuivi";
import { cleanDisplaySeparators } from "@/lib/displayText";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addDays, format, parseISO } from "date-fns";
import { formatEuroCompact } from "@/lib/formatEuroCompact";
import { fr } from "date-fns/locale";
import {
  Briefcase,
  BookOpen,
  MapPin,
  Settings,
  ChevronRight,
  CalendarDays,
  Target,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";

export const Route = createFileRoute("/commerce/")({
  component: HomePage,
});

function HomePage() {
  const { data: aos = [] } = useAppelsOffres();

  const actifs = aos.filter((a) => !["gagne", "perdu", "abandonne"].includes(a.statut));
  const urgents = actifs.filter((a) => {
    const d = daysUntil(a.date_limite_depot);
    return d != null && d >= 0 && d <= 14;
  });
  const enCours = aos.filter((a) => ["analyse", "en_cours"].includes(a.statut));
  const montantPipeline = actifs.reduce((s, a) => s + (a.montant_estime ?? 0), 0);
  const gagnes = aos.filter((a) => a.statut === "gagne");

  const todoItems = [
    urgents.length > 0
      ? { label: "AO à déposer bientôt", value: urgents.length, href: "/commerce/appels-offres" }
      : null,
    enCours.length > 0
      ? { label: "En analyse / en cours", value: enCours.length, href: "/commerce/appels-offres" }
      : null,
    gagnes.length > 0
      ? { label: "Marchés gagnés", value: gagnes.length, href: "/commerce/appels-offres" }
      : null,
  ].filter(Boolean) as Array<{ label: string; value: number; href: string }>;

  // 7 prochains jours à partir d'aujourd'hui ; seuls les jours avec un dépôt sont affichés.
  const today = new Date();
  const next7 = [0, 1, 2, 3, 4, 5, 6].map((offset) => format(addDays(today, offset), "yyyy-MM-dd"));

  const echeancesByDate = next7.reduce<Record<string, typeof urgents>>((acc, dateKey) => {
    acc[dateKey] = urgents.filter((ao) => {
      if (!ao.date_limite_depot) return false;
      return ao.date_limite_depot.slice(0, 10) === dateKey;
    });
    return acc;
  }, {});

  const echeancesSemaine = urgents.filter((ao) => {
    if (!ao.date_limite_depot) return false;
    const d = ao.date_limite_depot.slice(0, 10);
    return next7.includes(d);
  });
  const planningDates = next7.filter((d) => (echeancesByDate[d]?.length ?? 0) > 0);

  return (
    <AppShell title="Vue d'ensemble">
      <div className="space-y-4 pb-10 sm:space-y-8 sm:pb-12">
        {/* Résumé mobile : 3 chiffres clés lisibles d'un coup d'œil */}
        <div className="grid grid-cols-3 gap-2 lg:hidden">
          <Link
            to="/commerce/appels-offres"
            className="rounded-2xl border bg-card p-3 shadow-sm active:bg-muted/50"
          >
            <Target className="h-4 w-4 text-primary" />
            <p className="mt-2 text-xl font-bold leading-none tabular-nums">{actifs.length}</p>
            <p className="mt-1 text-[11px] leading-tight text-muted-foreground">Pipeline actif</p>
          </Link>
          <Link
            to="/commerce/appels-offres"
            className="rounded-2xl border bg-card p-3 shadow-sm active:bg-muted/50"
          >
            <TrendingUp className="h-4 w-4 text-primary" />
            <p className="mt-2 truncate text-xl font-bold leading-none tabular-nums">
              {formatEuroCompact(montantPipeline)}
            </p>
            <p className="mt-1 text-[11px] leading-tight text-muted-foreground">Montant HT</p>
          </Link>
          <Link
            to="/commerce/appels-offres"
            className="rounded-2xl border bg-card p-3 shadow-sm active:bg-muted/50"
          >
            <AlertTriangle className="h-4 w-4 text-destructive" />
            <p className="mt-2 text-xl font-bold leading-none tabular-nums">{urgents.length}</p>
            <p className="mt-1 text-[11px] leading-tight text-muted-foreground">
              Échéance &lt; 14j
            </p>
          </Link>
        </div>

        {/* Accès rapides mobile : rangée scrollable */}
        <div className="lg:hidden">
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                { to: "/commerce/appels-offres", label: "AO", icon: Briefcase },
                { to: "/commerce/catalogues", label: "Catalogues", icon: BookOpen },
                { to: "/commerce/prospection", label: "Prospection", icon: MapPin },
                { to: "/profil", label: "Profil", icon: Settings },
              ] as const
            ).map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className="flex flex-col items-center gap-1.5 rounded-2xl border bg-card px-1 py-2.5 text-center shadow-sm active:scale-[0.97] active:bg-muted/50 motion-safe:transition-transform"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="w-full truncate text-[11px] font-medium leading-none">
                  {label}
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="hidden items-stretch gap-4 lg:grid lg:grid-cols-[1.25fr_0.9fr_320px]">
          <div className="min-h-[170px] space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold tracking-tight">Bonjour</h2>
              <p className="text-sm text-muted-foreground">Votre semaine et vos accès rapides.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CommerceQuickAction
                to="/commerce/appels-offres"
                label="Nouvel AO"
                icon={Briefcase}
              />
              <CommerceQuickAction to="/commerce/catalogues" label="Catalogues" icon={BookOpen} />
              <CommerceQuickAction to="/commerce/prospection" label="Prospection" icon={MapPin} />
              <CommerceQuickAction to="/profil" label="Mon profil" icon={Settings} dashed />
            </div>
          </div>

          <Card className="flex h-full min-h-[170px] w-full min-w-0 flex-col border shadow-sm">
            <CardHeader className="shrink-0 pb-1.5 pt-4">
              <CardTitle className="text-base font-semibold">Indicateurs clés</CardTitle>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-2 pb-4 pt-0">
              <div className="flex min-h-0 flex-1 flex-col justify-center">
                <CommerceKpiBrick
                  title="Pipeline actif"
                  value={`${actifs.length} AO`}
                  icon={Target}
                  href="/commerce/appels-offres"
                  variant="positive"
                />
              </div>
              <div className="flex min-h-0 flex-1 flex-col justify-center">
                <CommerceKpiBrick
                  title="Montant estimé"
                  value={`${formatEuro(montantPipeline, 0)} HT`}
                  icon={TrendingUp}
                  href="/commerce/appels-offres"
                  variant="neutral"
                />
              </div>
              <div className="flex min-h-0 flex-1 flex-col justify-center">
                <CommerceKpiBrick
                  title="Échéances < 14j"
                  value={String(urgents.length)}
                  icon={AlertTriangle}
                  href="/commerce/appels-offres"
                  variant="alert"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="h-full min-h-[170px] border shadow-sm">
            <CardHeader className="pb-1.5 pt-4">
              <CardTitle className="text-base font-semibold">À faire</CardTitle>
              <p className="text-sm text-muted-foreground">Points d&apos;attention du jour</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {todoItems.length === 0 ? (
                <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  Vous êtes à jour.
                </div>
              ) : (
                todoItems.slice(0, 3).map((item) => (
                  <Link
                    key={item.label}
                    to={item.href}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 transition-colors hover:bg-muted/40"
                  >
                    <span className="text-sm font-medium">{item.label}</span>
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                      {item.value}
                    </span>
                  </Link>
                ))
              )}
              <Button variant="ghost" size="sm" className="w-full justify-between" asChild>
                <Link to="/commerce/appels-offres">
                  Voir tout
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* À faire — version mobile */}
        <section className="space-y-2 lg:hidden">
          <h2 className="px-0.5 text-sm font-semibold tracking-tight">À faire</h2>
          {todoItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-4 text-center text-sm text-muted-foreground">
              Vous êtes à jour.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
              {todoItems.slice(0, 3).map((item, i) => (
                <Link
                  key={item.label}
                  to={item.href}
                  className={`flex min-h-[52px] items-center justify-between gap-3 px-3.5 active:bg-muted/50 ${
                    i > 0 ? "border-t border-border/60" : ""
                  }`}
                >
                  <span className="min-w-0 truncate text-sm font-medium">{item.label}</span>
                  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 px-1.5 text-xs font-semibold text-primary tabular-nums">
                    {item.value}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Échéances — liste simple sur mobile, colonnes sur desktop */}
        <Card className="overflow-hidden border bg-gradient-to-br from-card to-muted/20 shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">À rendre sous 7 jours</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground sm:text-sm">Dates limites de dépôt</p>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" asChild>
                <Link to="/commerce/appels-offres">
                  Ouvrir
                  <ChevronRight className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-3 sm:px-6">
            {echeancesSemaine.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aucun dépôt dans les 7 prochains jours.
              </p>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-3">
                {planningDates.map((dateKey) => {
                  const jour = echeancesByDate[dateKey] ?? [];
                  if (jour.length === 0) {
                    return (
                      <div
                        key={dateKey}
                        className="hidden space-y-2 rounded-xl border bg-background/70 p-2.5 lg:block"
                      >
                        <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {format(parseISO(dateKey), "EEE d MMM", { locale: fr })}
                        </p>
                        <div className="rounded-lg border border-dashed bg-card px-3 py-4 text-center text-xs text-muted-foreground">
                          Aucun dépôt prévu
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={dateKey}
                      className="min-w-0 space-y-2 rounded-xl border bg-background/70 p-2.5"
                    >
                      <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {format(parseISO(dateKey), "EEE d MMM", { locale: fr })}
                      </p>
                      <div className="space-y-2">
                        {jour.slice(0, 4).map((ao) => (
                          <Link
                            key={ao.id}
                            to="/commerce/appels-offres/$aoId"
                            params={{ aoId: ao.id }}
                            className="flex min-h-[52px] items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 transition-colors active:bg-muted/50 hover:bg-muted/40"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">
                                {ao.donneur_ordre_libre ??
                                  ao.clients?.nom_entreprise ??
                                  ao.reference}
                                {ao.heure_limite_depot ? (
                                  <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                                    {formatHeureLimite(ao.heure_limite_depot)}
                                  </span>
                                ) : null}
                              </p>
                              <p className="line-clamp-2 text-xs leading-snug text-muted-foreground">
                                {cleanDisplaySeparators(ao.titre)}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
