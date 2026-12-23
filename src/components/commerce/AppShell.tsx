import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useTheme } from "@/contexts/ThemeContext";
import { openMobileTutorial } from "@/lib/mobileTutorial";
import {
  Plus,
  ChevronLeft,
  Menu,
  User,
  Sun,
  RotateCw,
  GraduationCap,
  LogOut,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useState } from "react";
import { MobileOnboarding } from "@/components/commerce/MobileOnboarding";
import { AppSidebar, sidebarOffsetClass, useSidebarCollapsed } from "@/components/AppSidebar";
import { ThemeSegmentToggle } from "@/components/ThemeSegmentToggle";
import { CommerceProfileMenu } from "@/components/commerce/CommerceProfileMenu";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { useAppAccess } from "@/hooks/useAppAccess";
import { COMMERCE_NAV } from "@/lib/commerceNav";
import { AO_STATUT_STYLES } from "@/lib/aoStatusStyles";
import type { AoStatut } from "@/lib/commerceTypes";

const NAV = COMMERCE_NAV;

const MOBILE_LABELS: Record<string, string> = {
  "/commerce": "Accueil",
  "/commerce/appels-offres": "AO",
  "/commerce/prix": "Prix",
  "/commerce/ce": "CE",
  "/commerce/catalogues": "BPU",
  "/commerce/fournisseurs": "Fourn.",
  "/commerce/prospection": "Prospect",
  "/commerce/admin": "Admin",
};

export function AppShell({
  title,
  subtitle,
  titleIcon: TitleIcon,
  children,
  actions,
  inlineAction,
  back,
  banner,
  belowHeader,
  titleExtra,
  flush = false,
  syncLabel,
  primaryAction,
  headerExtra,
  contentClassName,
  mobileFooter,
}: {
  title: string;
  subtitle?: string;
  titleIcon?: LucideIcon;
  children: React.ReactNode;
  actions?: React.ReactNode;
  inlineAction?: React.ReactNode;
  back?: { to: string; label?: string; onNavigate?: () => void };
  banner?: React.ReactNode;
  belowHeader?: React.ReactNode;
  /** Contenu affiché dans le header, juste après le titre (ex. onglets). */
  titleExtra?: React.ReactNode;
  flush?: boolean;
  syncLabel?: string | null;
  primaryAction?: { label: string; onClick: () => void } | undefined;
  headerExtra?: React.ReactNode;
  contentClassName?: string;
  mobileFooter?: React.ReactNode;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { hasModule } = useCommerceAuth();
  const [collapsed] = useSidebarCollapsed();
  const visibleNav = NAV.filter((item) => hasModule(item.module));

  return (
    <TooltipProvider delayDuration={200}>
      <div className="commerce-shell flex h-dvh max-h-dvh flex-col overflow-hidden bg-background">
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <AppSidebar />

          <main
            className={cn(
              "ml-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-[margin] duration-200",
              sidebarOffsetClass(collapsed),
            )}
          >
            <header className="z-10 shrink-0 border-b border-border/80 bg-background px-3 pb-2 pt-[max(0.375rem,env(safe-area-inset-top))] sm:px-6 lg:py-3">
              <div className="mx-auto w-full max-w-[1920px]">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-nowrap sm:justify-between sm:gap-3">
                  <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:gap-3">
                    {back ? (
                      back.onNavigate ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="-ml-1.5 h-9 w-9 gap-1 p-0 max-sm:border-transparent max-sm:bg-transparent max-sm:shadow-none sm:ml-0 sm:h-8 sm:w-auto sm:px-3 shrink-0"
                          onClick={back.onNavigate}
                        >
                          <ChevronLeft className="h-4 w-4" />
                          <span className="sr-only sm:not-sr-only">{back.label ?? "Retour"}</span>
                        </Button>
                      ) : (
                        <Link to={back.to} className="shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            className="-ml-1.5 h-9 w-9 gap-1 p-0 max-sm:border-transparent max-sm:bg-transparent max-sm:shadow-none sm:ml-0 sm:h-8 sm:w-auto sm:px-3"
                          >
                            <ChevronLeft className="h-4 w-4" />
                            <span className="sr-only sm:not-sr-only">{back.label ?? "Retour"}</span>
                          </Button>
                        </Link>
                      )
                    ) : null}
                    <div className="flex min-w-0 items-center gap-2.5">
                      {TitleIcon ? (
                        <TitleIcon
                          className="hidden h-5 w-5 shrink-0 text-primary sm:block"
                          strokeWidth={2.2}
                        />
                      ) : null}
                      <div className="min-w-0">
                        <h1 className="truncate text-[17px] font-semibold leading-tight tracking-tight lg:text-xl lg:font-bold">
                          {title}
                        </h1>
                        {(subtitle || syncLabel) && (
                          <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">
                            {subtitle}
                            {subtitle && syncLabel ? (
                              <span className="hidden sm:inline">
                                {" · "}
                                {`Dernière synchro ERP : ${syncLabel}`}
                              </span>
                            ) : null}
                            {!subtitle && syncLabel ? (
                              <span className="hidden sm:inline">{`Dernière synchro ERP : ${syncLabel}`}</span>
                            ) : null}
                          </p>
                        )}
                      </div>
                    </div>
                    {titleExtra ? (
                      <div className="hidden shrink-0 sm:block">{titleExtra}</div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-1.5 sm:min-w-0 sm:shrink sm:gap-2">
                    {headerExtra ? (
                      <div className="hidden items-center sm:flex">{headerExtra}</div>
                    ) : null}
                    {banner ? (
                      <div className="hidden items-center gap-1.5 sm:flex">{banner}</div>
                    ) : null}
                    {inlineAction ? (
                      <div className="flex shrink-0 items-center">{inlineAction}</div>
                    ) : null}
                    <div className="hidden items-center gap-2 sm:flex">{actions}</div>
                    {primaryAction ? (
                      <Button
                        size="sm"
                        className="h-9 w-9 gap-2 p-0 sm:h-8 sm:w-auto sm:px-3"
                        onClick={primaryAction.onClick}
                      >
                        <Plus className="h-4 w-4" />
                        <span className="sr-only sm:not-sr-only">{primaryAction.label}</span>
                      </Button>
                    ) : null}
                    <ThemeSegmentToggle className="hidden sm:flex" />
                    <CommerceProfileMenu className="hidden shrink-0 lg:flex" />
                  </div>
                </div>

                {(actions || banner) && (
                  <div className="mt-1.5 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] sm:hidden [&::-webkit-scrollbar]:hidden">
                    {banner}
                    {actions}
                  </div>
                )}
              </div>
            </header>

            {belowHeader ? (
              <div className="z-20 shrink-0 border-b border-border/60">{belowHeader}</div>
            ) : null}

            <div
              className={cn(
                "commerce-main-enter min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-none",
                flush ? "" : "mx-auto w-full max-w-[1920px] px-3 py-4 sm:px-6 sm:py-6",
                contentClassName,
              )}
            >
              {children}
            </div>

            {mobileFooter ? (
              <div className="shrink-0 border-t border-border/80 bg-background lg:hidden">
                {mobileFooter}
              </div>
            ) : null}
          </main>
        </div>

        <MobileNav items={visibleNav} pathname={pathname} />
        <MobileOnboarding />
      </div>
    </TooltipProvider>
  );
}

/**
 * Barre du bas sur téléphone : les AO en accès direct, toutes les autres sections
 * dans le même menu latéral que Finance (rubriques Modules, Commerce, Compte).
 */
function MobileNav({ items, pathname }: { items: typeof NAV; pathname: string }) {
  const [open, setOpen] = useState(false);
  const { signOut } = useCommerceAuth();
  const { modules } = useAppAccess();
  const navigate = useNavigate();
  const { resolvedTheme, setTheme } = useTheme();
  const sombre = resolvedTheme === "dark";
  // Compte : regroupé ici pour n'avoir qu'un seul menu sur téléphone.
  const accountItems: Array<{
    label: string;
    icon: LucideIcon;
    onClick: () => void;
    danger?: boolean;
  }> = [
    { label: "Mon profil", icon: User, onClick: () => void navigate({ to: "/profil" }) },
    { label: "Revoir le tutoriel", icon: GraduationCap, onClick: openMobileTutorial },
    {
      label: "Déconnexion",
      icon: LogOut,
      danger: true,
      onClick: () => void signOut().then(() => navigate({ to: "/login" })),
    },
  ];
  const isActive = (item: (typeof NAV)[number]) =>
    item.exact ? pathname === item.to : pathname.startsWith(item.to);
  const ao = items.find((i) => i.to === "/commerce/appels-offres");
  const others = items.filter((i) => i.to !== "/commerce/appels-offres");
  const otherActive = others.find(isActive);

  const groups: Array<{
    title: string;
    items: Array<{ to: string; label: string; exact?: boolean | undefined }>;
  }> = [
    ...(modules.length > 1
      ? [
          {
            title: "Modules",
            items: [
              { to: "/", label: "Accueil RMS", exact: true },
              ...modules
                .filter((m) => m.id !== "commerce")
                .map((m) => ({ to: m.href, label: m.label })),
            ],
          },
        ]
      : []),
    {
      title: "Commerce",
      items: others.map((i) => ({ to: i.to, label: i.label, exact: i.exact })),
    },
  ];

  const tabClass = (active: boolean) =>
    cn(
      "flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-none transition-colors",
      active ? "text-primary" : "text-muted-foreground active:bg-muted",
    );
  const pill = (active: boolean) =>
    cn(
      "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
      active ? "bg-primary/12" : "bg-transparent",
    );

  return (
    <>
      <nav className="flex shrink-0 border-t border-border/60 bg-card px-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 lg:hidden">
        {ao ? (
          <Link
            to={ao.to}
            aria-current={isActive(ao) ? "page" : undefined}
            className={tabClass(isActive(ao))}
          >
            <span className={pill(isActive(ao))}>
              <ao.icon className={cn("h-[18px] w-[18px]", isActive(ao) && "stroke-[2.5]")} />
            </span>
            Appels d&apos;offres
          </Link>
        ) : null}
        {others.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={tabClass(Boolean(otherActive))}
          >
            <span className={pill(Boolean(otherActive))}>
              {otherActive ? (
                <otherActive.icon className="h-[18px] w-[18px] stroke-[2.5]" />
              ) : (
                <Menu className="h-[18px] w-[18px]" />
              )}
            </span>
            {otherActive ? (MOBILE_LABELS[otherActive.to] ?? otherActive.label) : "Menu"}
          </button>
        ) : null}
      </nav>

      {/* Même menu que Finance : panneau à gauche, pages groupées par rubrique. */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[86vw] max-w-sm overflow-y-auto p-0">
          <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
            <SheetTitle className="text-base">Autres pages</SheetTitle>
            <SheetDescription className="text-xs">
              Les appels d&apos;offres sont dans la barre du bas.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-5 px-4 py-4">
            {groups.map((group) => (
              <div key={group.title}>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.title}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = item.exact
                      ? pathname === item.to
                      : pathname === item.to || pathname.startsWith(`${item.to}/`);
                    return (
                      <li key={item.to}>
                        <Link
                          to={item.to}
                          onClick={() => setOpen(false)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors",
                            active
                              ? "bg-primary/10 font-semibold text-primary"
                              : "text-foreground active:bg-muted",
                          )}
                        >
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Compte
              </p>
              <ul className="space-y-0.5">
                {accountItems.map((it) => (
                  <li key={it.label}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        it.onClick();
                      }}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors active:bg-muted",
                        it.danger ? "text-destructive" : "text-foreground",
                      )}
                    >
                      <it.icon className="h-4 w-4 text-muted-foreground" />
                      {it.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex gap-2 border-t border-border/60 pt-4">
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => setTheme(sombre ? "light" : "dark")}
              >
                <Sun className="mr-2 h-4 w-4" /> Thème
              </Button>
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => window.location.reload()}
              >
                <RotateCw className="mr-2 h-4 w-4" /> Actualiser
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

export function Panel({
  title,
  children,
  actions,
  className,
  bodyClassName,
  description,
}: {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  description?: string;
}) {
  return (
    <section
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(16,24,40,0.25)]",
        className,
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-2 sm:px-4 lg:py-2.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold tracking-tight">{title}</h2>
          {description ? (
            <p className="truncate text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions}
      </div>
      <div className={cn("p-3 sm:p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function StatusBadge({
  statut,
  labels,
}: {
  statut: string;
  labels: Record<string, string>;
}) {
  const style = AO_STATUT_STYLES[statut as AoStatut];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        style?.badge ?? "bg-muted text-foreground border-border",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", style?.dot ?? "bg-muted-foreground")} />
      {labels[statut] ?? statut}
    </span>
  );
}
