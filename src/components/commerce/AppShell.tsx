import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useTheme } from "@/contexts/ThemeContext";
import { openMobileTutorial } from "@/lib/mobileTutorial";
import {
  LayoutDashboard,
  Briefcase,
  BookOpen,
  Users,
  MapPin,
  Settings,
  RotateCw,
  Plus,
  ChevronLeft,
  Menu,
  X,
  User,
  Sun,
  Moon,
  GraduationCap,
  LogOut,
  TrendingUp,
  type LucideIcon,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useState } from "react";
import { MobileOnboarding } from "@/components/commerce/MobileOnboarding";
import { MeselecAppLogoSwitcher } from "@/components/MeselecAppLogoSwitcher";
import { ThemeSegmentToggle } from "@/components/ThemeSegmentToggle";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CommerceProfileMenu } from "@/components/commerce/CommerceProfileMenu";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { useAppAccess } from "@/hooks/useAppAccess";
import type { CommerceModule } from "@/lib/commerceModuleRoles";
import { AO_STATUT_STYLES } from "@/lib/aoStatusStyles";
import type { AoStatut } from "@/lib/commerceTypes";

const NAV: Array<{
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  module: CommerceModule;
}> = [
  {
    to: "/commerce",
    label: "Vue d'ensemble",
    icon: LayoutDashboard,
    exact: true,
    module: "dashboard",
  },
  {
    to: "/commerce/appels-offres",
    label: "Appels d'offres",
    icon: Briefcase,
    module: "appels_offres",
  },
  { to: "/commerce/ce", label: "Croissance externe", icon: TrendingUp, module: "ce" },
  { to: "/commerce/catalogues", label: "Catalogues BPU", icon: BookOpen, module: "catalogues" },
  { to: "/commerce/fournisseurs", label: "Fournisseurs", icon: Users, module: "fournisseurs" },
  { to: "/commerce/prospection", label: "Prospection", icon: MapPin, module: "prospection" },
  { to: "/commerce/admin", label: "Administration", icon: Settings, module: "admin" },
];

const MOBILE_LABELS: Record<string, string> = {
  "/commerce": "Accueil",
  "/commerce/appels-offres": "AO",
  "/commerce/ce": "CE",
  "/commerce/catalogues": "BPU",
  "/commerce/fournisseurs": "Fourn.",
  "/commerce/prospection": "Prospect",
  "/commerce/admin": "Admin",
};

function sidebarItemClass(active: boolean) {
  return cn(
    "relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150",
    active
      ? "bg-white/20 text-white shadow-sm before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-white"
      : "text-white/80 hover:bg-white/15 hover:text-white",
  );
}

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
  const visibleNav = NAV.filter((item) => hasModule(item.module));

  return (
    <TooltipProvider delayDuration={200}>
      <div className="commerce-shell flex h-dvh max-h-dvh flex-col overflow-hidden bg-background">
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="rms-sidebar fixed bottom-0 left-0 top-0 z-40 hidden w-14 lg:flex">
            <div className="flex h-full w-full flex-col">
              <div className="rms-sidebar-divider border-b p-2">
                <MeselecAppLogoSwitcher />
              </div>
              <ScrollArea className="flex-1 px-1.5 py-3">
                <nav className="flex flex-col items-center space-y-2.5">
                  {visibleNav.map((item) => {
                    const active = item.exact ? pathname === item.to : pathname.startsWith(item.to);
                    const Icon = item.icon;
                    return (
                      <Tooltip key={item.to}>
                        <TooltipTrigger asChild>
                          <Link to={item.to} className={sidebarItemClass(active)}>
                            <Icon className="h-4 w-4 shrink-0" strokeWidth={2.6} />
                          </Link>
                        </TooltipTrigger>
                        <TooltipContent side="right">{item.label}</TooltipContent>
                      </Tooltip>
                    );
                  })}
                </nav>
              </ScrollArea>
              <div className="rms-sidebar-divider space-y-1.5 border-t p-1.5">
                <div className="rms-sidebar-tools flex flex-col items-center gap-1 rounded-lg p-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div>
                        <ThemeToggle
                          iconOnly
                          className="h-7 w-7 text-white/80 hover:bg-white/10 hover:text-white hover:bg-transparent"
                        />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="right">Thème</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-white/80 hover:bg-white/10 hover:text-white"
                        onClick={() => window.location.reload()}
                      >
                        <RotateCw className="h-3.5 w-3.5" strokeWidth={2.6} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Actualiser</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </div>
          </aside>

          <main className="ml-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:ml-14">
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
 * dans un menu qui s'ouvre à droite.
 */
function MobileNav({ items, pathname }: { items: typeof NAV; pathname: string }) {
  const [open, setOpen] = useState(false);
  const { signOut } = useCommerceAuth();
  const { hasFinance } = useAppAccess();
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
    ...(hasFinance
      ? [
          {
            label: "Module Finance",
            icon: Wallet,
            onClick: () => void navigate({ to: "/finance" }),
          },
        ]
      : []),
    { label: "Mon profil", icon: User, onClick: () => void navigate({ to: "/profil" }) },
    {
      label: sombre ? "Thème clair" : "Thème sombre",
      icon: sombre ? Sun : Moon,
      onClick: () => setTheme(sombre ? "light" : "dark"),
    },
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

      {/* Menu plein écran : grands intitulés, fermeture en haut à droite */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex h-full w-full max-w-none flex-col gap-0 border-0 bg-background p-0 sm:max-w-none [&>button:first-child]:hidden"
        >
          <div className="flex shrink-0 justify-end px-5 pt-[max(1rem,env(safe-area-inset-top))]">
            <SheetClose
              aria-label="Fermer le menu"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-border text-foreground active:bg-muted"
            >
              <X className="h-5 w-5" />
            </SheetClose>
          </div>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <nav className="flex flex-1 flex-col justify-center gap-1 overflow-y-auto px-7">
            {others.map((item) => {
              const active = isActive(item);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "py-2.5 text-[2rem] font-bold leading-tight tracking-tight transition-colors active:opacity-60",
                    active ? "text-primary" : "text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="shrink-0 border-t border-border/60 px-7 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            {accountItems.map((it) => (
              <button
                key={it.label}
                type="button"
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                className={cn(
                  "flex min-h-[44px] w-full items-center gap-3 text-[17px] font-medium active:opacity-60",
                  it.danger ? "text-destructive" : "text-muted-foreground",
                )}
              >
                <it.icon className="h-5 w-5" />
                {it.label}
              </button>
            ))}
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
