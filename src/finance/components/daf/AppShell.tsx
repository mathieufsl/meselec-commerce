import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Wallet,
  BarChart3,
  Settings,
  RotateCw,
  Sun,
  Menu,
  ChevronDown,
  PanelLeftClose,
  PanelLeft,
  HardHat,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { DafProfileMenu } from "@/finance/components/daf/DafProfileMenu";
import { CompanySwitcher } from "@/finance/components/daf/CompanySwitcher";
import { ModuleReadOnlyBanner } from "@/finance/components/daf/ModuleAccess";
import { MeselecAppLogoSwitcher } from "@/components/MeselecAppLogoSwitcher";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/hooks/useAppAccess";
import { SetupProgressBar } from "@/finance/components/daf/SetupProgress";
import { useDailyPennylaneSync } from "@/finance/hooks/useDailyPennylaneSync";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import { getLastLocalSaveAt, useDafStore } from "@/finance/lib/dafStore";
import { bankBalanceHint } from "@/finance/lib/bankFreshness";
import { fmtEuro } from "@/finance/lib/format";
import { buildDafAlerts } from "@/finance/lib/morningBrief";
import { anomalyBadgeCount } from "@/finance/lib/anomalyDetection";
import { buildDafBreadcrumb } from "@/finance/lib/dafBreadcrumb";
import { moduleForPath, type DafModuleId } from "@/finance/lib/dafModules";
import {
  isPostesPath,
  POSTES_DEFAULT_HREF,
  POSTES_SECTIONS,
  postesSectionFromPath,
} from "@/finance/lib/postesNav";
import {
  ANALYTIQUE_DEFAULT_HREF,
  ANALYTIQUE_SECTIONS,
  analytiqueSectionFromPath,
  isAnalytiquePath,
} from "@/finance/lib/analytiqueNav";

const SIDEBAR_COLLAPSED_KEY = "meselec-finance-sidebar-collapsed";

const NAV: Array<{ to: string; label: string; icon: LucideIcon; exact?: boolean }> = [
  { to: "/finance", label: "Accueil", icon: LayoutDashboard, exact: true },
  { to: "/finance/tresorerie", label: "Gestion tréso", icon: Waves },
  { to: "/finance/chantiers", label: "Chantiers", icon: HardHat },
  { to: "/finance/reglages", label: "Réglages", icon: Settings },
];

/** Entrées Analyses hors onglets analytique (P&L / TCD…). */
const ANALYSES_EXTRA = [
  { to: "/finance/situation", label: "Situation" },
  { to: "/finance/forecast", label: "Prévisions" },
] as const;

function isAnalysesMenuPath(pathname: string): boolean {
  return (
    isAnalytiquePath(pathname) ||
    pathname === "/finance/situation" ||
    pathname.startsWith("/finance/situation/") ||
    pathname === "/finance/forecast" ||
    pathname.startsWith("/finance/forecast/")
  );
}

/** Raccourcis pouce : les 5 pages du quotidien. Le ☰ couvre le reste. */
const MOBILE_NAV: Array<{ to: string; label: string; icon: LucideIcon; exact?: boolean }> = [
  { to: "/finance", label: "Accueil", icon: LayoutDashboard, exact: true },
  { to: "/finance/tresorerie", label: "Tréso", icon: Waves },
  { to: "/finance/chantiers", label: "Chantiers", icon: HardHat },
  { to: POSTES_DEFAULT_HREF, label: "Factures", icon: Wallet },
  { to: ANALYTIQUE_DEFAULT_HREF, label: "Analyses", icon: BarChart3 },
];

function sidebarLinkClass(active: boolean, collapsed: boolean) {
  return cn(
    "relative flex w-full items-center gap-2.5 rounded-lg text-sm font-medium transition-colors duration-150",
    collapsed ? "h-9 w-9 justify-center px-0" : "h-9 px-2.5",
    active
      ? "bg-white/20 text-white shadow-sm before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-white"
      : "text-white/85 hover:bg-white/15 hover:text-white",
  );
}

function SidebarNavLink({
  to,
  label,
  icon: Icon,
  active,
  collapsed,
  badge,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  collapsed: boolean;
  badge?: number | undefined;
}) {
  const link = (
    <Link
      to={to}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={sidebarLinkClass(active, collapsed)}
    >
      <span className="relative">
        <Icon className="h-4 w-4 shrink-0" strokeWidth={2.6} />
        {badge ? (
          <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-error px-0.5 text-[9px] font-bold text-white">
            {badge > 9 ? "9+" : badge}
          </span>
        ) : null}
      </span>
      {!collapsed ? <span className="truncate">{label}</span> : null}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function SidebarAccordion({
  label,
  icon: Icon,
  active,
  collapsed,
  open,
  onToggle,
  defaultHref,
  children,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  collapsed: boolean;
  open: boolean;
  onToggle: () => void;
  defaultHref: string;
  children: React.ReactNode;
}) {
  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link to={defaultHref} aria-label={label} className={sidebarLinkClass(active, true)}>
            <Icon className="h-4 w-4 shrink-0" strokeWidth={2.6} />
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(sidebarLinkClass(active, false), "justify-between")}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon className="h-4 w-4 shrink-0" strokeWidth={2.6} />
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 opacity-80 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div className="mt-1 space-y-0.5 border-l border-white/20 pl-2 ml-3">{children}</div>
      ) : null}
    </div>
  );
}

function SidebarSubLink({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        "flex min-h-8 items-center rounded-md px-2 text-[13px] transition-colors",
        active
          ? "bg-white/20 font-semibold text-white"
          : "text-white/75 hover:bg-white/10 hover:text-white",
      )}
    >
      {label}
    </Link>
  );
}

function DafBreadcrumb({ pathname }: { pathname: string }) {
  const crumbs = buildDafBreadcrumb(pathname);
  if (crumbs.length <= 1) return null;

  return (
    <nav
      aria-label="Fil d'Ariane"
      className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground"
    >
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        return (
          <span key={`${crumb.label}-${index}`} className="flex items-center gap-1">
            {index > 0 ? <span aria-hidden="true">/</span> : null}
            {isLast || !crumb.to ? (
              <span className={cn(isLast && "text-foreground/70")}>{crumb.label}</span>
            ) : (
              <Link to={crumb.to} className="hover:text-foreground hover:underline">
                {crumb.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/** Bascule clair/sombre persistée (thème commun à toute l'appli). */
function useToggleTheme() {
  const { resolvedTheme, setTheme } = useTheme();
  return () => setTheme(resolvedTheme === "dark" ? "light" : "dark");
}

function MobileNavSheet({ pathname }: { pathname: string }) {
  const toggleTheme = useToggleTheme();
  const { hasCommerce } = useAppAccess();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { canRead } = useDafPermissions();

  // Pas de Accueil / Tréso / Chantiers ici : déjà dans la barre du bas.
  const groups: Array<{ title: string; items: Array<{ to: string; label: string }> }> = [
    ...(hasCommerce
      ? [
          {
            title: "Modules",
            items: [
              { to: "/", label: "Accueil RMS" },
              { to: "/commerce", label: "Commerce" },
            ],
          },
        ]
      : []),
    ...(canRead("postes")
      ? [
          {
            title: "Factures & charges",
            items: POSTES_SECTIONS.map((s) => ({ to: s.to, label: s.label })),
          },
        ]
      : []),
    ...(canRead("analyses")
      ? [
          {
            title: "Analyses",
            items: [
              ...ANALYSES_EXTRA.map((s) => ({ to: s.to, label: s.label })),
              ...ANALYTIQUE_SECTIONS.map((s) => ({ to: s.to, label: s.label })),
            ],
          },
        ]
      : []),
    ...(canRead("admin")
      ? [{ title: "Réglages", items: [{ to: "/finance/reglages", label: "Réglages" }] }]
      : []),
  ];

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-10 w-10 shrink-0 lg:hidden"
          aria-label="Menu complet"
        >
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[86vw] max-w-sm overflow-y-auto p-0">
        <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
          <SheetTitle className="text-base">Autres pages</SheetTitle>
          <SheetDescription className="text-xs">
            Accueil, Tréso, Chantiers, Factures et Analyses sont dans la barre du bas.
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
                  const active =
                    item.to === "/finance"
                      ? pathname === "/finance" || pathname === "/finance/"
                      : pathname.startsWith(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        onClick={close}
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

          <div className="flex gap-2 border-t border-border/60 pt-4">
            <Button variant="outline" className="h-11 flex-1" onClick={toggleTheme}>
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
  );
}

export function AppShell({
  title,
  subtitle,
  children,
  actions,
  flush = false,
  headerSlot = false,
  syncLabel,
  contentClassName,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  flush?: boolean;
  /** Bureau : le titre laisse la place à un emplacement rempli par la page (portail). */
  headerSlot?: boolean;
  syncLabel?: string | null;
  contentClassName?: string | undefined;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [collapsed, setCollapsed] = useState(false);
  const [postesOpen, setPostesOpen] = useState(() => isPostesPath(pathname));
  const [analytiqueOpen, setAnalytiqueOpen] = useState(() => isAnalysesMenuPath(pathname));
  const store = useDafStore();
  const { canRead } = useDafPermissions();
  const toggleTheme = useToggleTheme();
  useDailyPennylaneSync();

  const showModule = (module: DafModuleId | null) => (module ? canRead(module) : true);
  const showTreso = showModule("tresorerie");
  const showChantiers = showModule("chantiers");
  const showPostes = showModule("postes");
  const showAnalyses = showModule("analyses");
  const showAdmin = showModule("admin");
  const currentModule = moduleForPath(pathname);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      if (raw === "1") setCollapsed(true);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (isPostesPath(pathname)) setPostesOpen(true);
    if (isAnalysesMenuPath(pathname)) setAnalytiqueOpen(true);
  }, [pathname]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const resolvedSync =
    syncLabel ??
    (store.lastSyncAt
      ? new Date(store.lastSyncAt).toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null);
  const localSaveAt = getLastLocalSaveAt();
  const localSaveLabel = localSaveAt
    ? new Date(localSaveAt).toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const alertCount = buildDafAlerts(store).filter((a) => a.severity !== "info").length;
  const anomalyCount = anomalyBadgeCount(store);
  const situationBadge = alertCount + anomalyCount;
  const banque = store.bankBalance ?? 0;
  const banqueHint = bankBalanceHint(store.bankRefreshedAt);

  const postesSection = postesSectionFromPath(pathname);
  const analytiqueSection = analytiqueSectionFromPath(pathname);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="daf-shell flex h-dvh max-h-dvh flex-col overflow-hidden bg-background">
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside
            className={cn(
              "rms-sidebar fixed bottom-0 left-0 top-0 z-40 hidden transition-[width] duration-200 lg:flex",
              collapsed ? "w-14" : "w-52",
            )}
          >
            <div className="flex h-full w-full flex-col">
              <div
                className={cn(
                  "rms-sidebar-divider flex items-center border-b",
                  collapsed ? "justify-center p-2" : "justify-between gap-2 p-2.5",
                )}
              >
                <MeselecAppLogoSwitcher />
                {!collapsed ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-white/80 hover:bg-white/10 hover:text-white"
                    onClick={toggleCollapsed}
                    aria-label="Replier la barre latérale"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </Button>
                ) : null}
              </div>

              <ScrollArea className={cn("flex-1 py-3", collapsed ? "px-1.5" : "px-2")}>
                <nav
                  className={cn(
                    "flex flex-col",
                    collapsed ? "items-center space-y-2" : "space-y-1",
                  )}
                >
                  {NAV.filter((item) => {
                    if (item.to === "/finance/reglages") return false;
                    if (item.to === "/finance/tresorerie") return showTreso;
                    if (item.to === "/finance/chantiers") return showChantiers;
                    return true;
                  }).map((item) => {
                    const active = item.exact ? pathname === item.to : pathname.startsWith(item.to);
                    return (
                      <SidebarNavLink
                        key={item.to}
                        to={item.to}
                        label={item.label}
                        icon={item.icon}
                        active={active}
                        collapsed={collapsed}
                        badge={
                          item.to === "/finance" && situationBadge > 0 ? situationBadge : undefined
                        }
                      />
                    );
                  })}

                  {showPostes ? (
                    <SidebarAccordion
                      label="Factures"
                      icon={Wallet}
                      active={isPostesPath(pathname)}
                      collapsed={collapsed}
                      open={postesOpen}
                      onToggle={() => setPostesOpen((v) => !v)}
                      defaultHref={POSTES_DEFAULT_HREF}
                    >
                      {POSTES_SECTIONS.map((item) => (
                        <SidebarSubLink
                          key={item.id}
                          to={item.to}
                          label={item.label}
                          active={postesSection?.id === item.id}
                        />
                      ))}
                    </SidebarAccordion>
                  ) : null}

                  {showAnalyses ? (
                    <SidebarAccordion
                      label="Analyses"
                      icon={BarChart3}
                      active={isAnalysesMenuPath(pathname)}
                      collapsed={collapsed}
                      open={analytiqueOpen}
                      onToggle={() => setAnalytiqueOpen((v) => !v)}
                      defaultHref={ANALYSES_EXTRA[0].to}
                    >
                      {ANALYSES_EXTRA.map((item) => (
                        <SidebarSubLink
                          key={item.to}
                          to={item.to}
                          label={item.label}
                          active={
                            item.to === "/finance/situation"
                              ? pathname === "/finance/situation" ||
                                pathname.startsWith("/finance/situation/")
                              : pathname === "/finance/forecast" ||
                                pathname.startsWith("/finance/forecast/")
                          }
                        />
                      ))}
                      {ANALYTIQUE_SECTIONS.map((item) => (
                        <SidebarSubLink
                          key={item.id}
                          to={item.to}
                          label={item.label}
                          active={analytiqueSection?.id === item.id}
                        />
                      ))}
                    </SidebarAccordion>
                  ) : null}

                  {showAdmin
                    ? NAV.filter((item) => item.to === "/finance/reglages").map((item) => {
                        const active = pathname.startsWith(item.to);
                        return (
                          <SidebarNavLink
                            key={item.to}
                            to={item.to}
                            label={item.label}
                            icon={item.icon}
                            active={active}
                            collapsed={collapsed}
                          />
                        );
                      })
                    : null}
                </nav>
              </ScrollArea>

              <div className="rms-sidebar-divider space-y-1.5 border-t p-1.5">
                <div
                  className={cn(
                    "rms-sidebar-tools flex gap-1 rounded-lg p-1",
                    collapsed ? "flex-col items-center" : "items-center justify-between",
                  )}
                >
                  <div className={cn("flex gap-1", collapsed ? "flex-col" : "")}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-white/80 hover:bg-white/10 hover:text-white"
                          onClick={toggleTheme}
                        >
                          <Sun className="h-3.5 w-3.5" strokeWidth={2.6} />
                        </Button>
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
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-white/80 hover:bg-white/10 hover:text-white"
                        onClick={toggleCollapsed}
                        aria-label={
                          collapsed ? "Déplier la barre latérale" : "Replier la barre latérale"
                        }
                      >
                        {collapsed ? (
                          <PanelLeft className="h-3.5 w-3.5" strokeWidth={2.4} />
                        ) : (
                          <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={2.4} />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      {collapsed ? "Déplier" : "Replier"}
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </div>
          </aside>

          <main
            className={cn(
              "ml-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-[margin] duration-200",
              collapsed ? "lg:ml-14" : "lg:ml-52",
            )}
          >
            <header className="z-10 shrink-0 border-b border-border/60 bg-card px-3 py-2 sm:px-6 sm:py-2.5">
              {/* Mobile : une ligne claire ; pages headerSlot (tréso) : société à la place du titre redondant. */}
              <div className="flex flex-col gap-2 lg:hidden">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                  <MobileNavSheet pathname={pathname} />
                  <Link
                    to="/finance/tresorerie"
                    className="min-w-0 rounded-lg px-1 py-0.5 text-center active:bg-muted"
                    title={banqueHint.hint}
                  >
                    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Banque
                      {banqueHint.stale ? (
                        <span className="ml-1 font-normal normal-case text-warning">
                          · à jour ?
                        </span>
                      ) : null}
                    </p>
                    <p
                      className={cn(
                        "truncate text-lg font-bold tabular-nums leading-tight tracking-tight",
                        banque < 0 && "text-error",
                      )}
                    >
                      {fmtEuro(banque, 0)}
                    </p>
                  </Link>
                  <DafProfileMenu className="shrink-0" />
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  {!headerSlot ? (
                    <div className="min-w-0 flex-1">
                      <h1 className="truncate text-[15px] font-semibold leading-tight tracking-tight">
                        {title}
                      </h1>
                    </div>
                  ) : null}
                  <CompanySwitcher
                    className={cn("min-w-0", headerSlot ? "flex-1 justify-center" : "shrink-0")}
                  />
                </div>
                {actions ? (
                  <div className="scrollbar-none -mx-3 flex items-center gap-2 overflow-x-auto px-3 pb-0.5 [&>*]:shrink-0">
                    {actions}
                  </div>
                ) : null}
              </div>

              {/* Desktop : une seule ligne utile */}
              <div className="mx-auto hidden w-full max-w-[1920px] items-center gap-4 lg:flex">
                {headerSlot ? (
                  <div
                    id="daf-header-slot"
                    className="relative flex min-w-0 flex-1 items-center overflow-visible"
                  />
                ) : (
                  <div className="min-w-0 flex-1">
                    <DafBreadcrumb pathname={pathname} />
                    <div className="mt-0.5 flex min-w-0 items-baseline gap-3">
                      <h1 className="truncate text-lg font-semibold leading-none tracking-tight">
                        {title}
                      </h1>
                      {subtitle ? (
                        <p className="hidden truncate text-xs text-muted-foreground xl:block">
                          {subtitle}
                        </p>
                      ) : null}
                    </div>
                  </div>
                )}

                <div className="flex shrink-0 items-center gap-3">
                  {!headerSlot && (resolvedSync || localSaveLabel) && (
                    <p className="hidden text-right text-[11px] leading-tight text-muted-foreground 2xl:block">
                      {resolvedSync ? <>Sync {resolvedSync}</> : null}
                      {resolvedSync && localSaveLabel ? <br /> : null}
                      {localSaveLabel ? <>Local {localSaveLabel}</> : null}
                    </p>
                  )}
                  {actions}
                  <CompanySwitcher compact={headerSlot} />
                  <DafProfileMenu className="shrink-0" {...(headerSlot ? { compact: true } : {})} />
                </div>
              </div>
            </header>

            <SetupProgressBar store={store} />

            <div
              className={cn(
                "daf-main-enter min-h-0 flex-1 overflow-y-auto overscroll-y-none",
                flush ? "" : "mx-auto w-full max-w-[1920px] px-3 py-4 sm:px-6 sm:py-6",
                contentClassName,
              )}
            >
              {currentModule ? (
                <ModuleReadOnlyBanner
                  module={currentModule}
                  className={cn("mb-2", flush && "mx-3 mt-2 sm:mx-5")}
                />
              ) : null}
              {children}
            </div>
          </main>
        </div>

        <nav
          aria-label="Raccourcis"
          className="grid shrink-0 grid-cols-5 gap-0.5 border-t border-border/60 bg-card/95 px-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur lg:hidden"
        >
          {MOBILE_NAV.filter((item) => {
            if (item.to === "/finance/tresorerie") return showTreso;
            if (item.to === "/finance/chantiers") return showChantiers;
            if (item.to.startsWith("/finance/postes")) return showPostes;
            if (item.to.startsWith("/finance/analytique")) return showAnalyses;
            return true;
          }).map((item) => {
            const active = item.to.startsWith("/finance/postes")
              ? isPostesPath(pathname)
              : item.to.startsWith("/finance/analytique")
                ? isAnalytiquePath(pathname)
                : item.exact
                  ? pathname === item.to
                  : pathname.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-[10px] font-medium leading-none transition-colors",
                  active ? "bg-primary/10 text-primary" : "text-muted-foreground active:bg-muted",
                )}
              >
                <Icon className={cn("h-[20px] w-[20px]", active && "stroke-[2.4]")} />
                <span className="w-full truncate text-center">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </TooltipProvider>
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
  className?: string | undefined;
  bodyClassName?: string | undefined;
  description?: string | undefined;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(16,24,40,0.25)]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-2.5 sm:px-4">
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

type KpiStripItem = {
  label: string;
  value: string;
  hint?: string | undefined;
  tone?: "default" | "good" | "bad" | "warn";
  /** Variation vs période précédente. format euro = affiche label seul (ex. ↑ +12 k€). */
  trend?: { value: number; label: string; format?: "pct" | "euro" } | undefined;
  /** Mini série (ex. 6 mois) affichée en sparkline. */
  sparkline?: number[];
  /** Lien cliquable (filtre / drill-down). */
  to?: string;
  search?: Record<string, string>;
  active?: boolean;
  onClick?: () => void;
};

function KpiSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 30;
  const h = 12;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 2) - 1;
      return `${x},${y}`;
    })
    .join(" ");
  const up = values[values.length - 1]! >= values[0]!;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-3 w-[30px] shrink-0" aria-hidden>
      <polyline
        fill="none"
        stroke={up ? "var(--color-success, #04A957)" : "var(--color-error, #E5484D)"}
        strokeWidth="1.25"
        points={points}
      />
    </svg>
  );
}

export function KpiStrip({ items, className }: { items: KpiStripItem[]; className?: string }) {
  const value = (item: KpiStripItem) => (
    <div className="mt-1 flex items-end justify-between gap-2">
      <p
        className={cn(
          "text-base font-bold tabular-nums tracking-tight",
          item.tone === "good" && "text-success",
          item.tone === "bad" && "text-error",
          item.tone === "warn" && "text-warning",
        )}
      >
        {item.value}
      </p>
      {item.sparkline?.length ? <KpiSparkline values={item.sparkline} /> : null}
    </div>
  );

  const shellClass = (item: KpiStripItem, mobile: boolean) =>
    cn(
      mobile
        ? "rounded-xl border border-border/70 bg-card px-3 py-2.5 shadow-sm text-left"
        : "min-w-[140px] flex-1 px-4 py-3 text-left",
      (item.to || item.onClick) &&
        "cursor-pointer transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      item.active && "bg-primary/5 ring-1 ring-inset ring-primary/30",
    );

  const body = (item: KpiStripItem) => (
    <>
      <p className="text-[10px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground">
        {item.label}
        {item.to || item.onClick ? (
          <span className="ml-1 font-normal normal-case tracking-normal opacity-60">↗</span>
        ) : null}
      </p>
      {value(item)}
      {item.trend ? (
        <p
          className={cn(
            "mt-0.5 text-[10px] font-medium tabular-nums",
            item.trend.value >= 0 ? "text-success" : "text-error",
          )}
        >
          {item.trend.format === "euro"
            ? item.trend.label
            : `${item.trend.value >= 0 ? "+" : ""}${item.trend.value.toFixed(1).replace(".", ",")} % ${item.trend.label}`}
        </p>
      ) : null}
      {item.hint ? (
        <p className="mt-0.5 text-[10px] leading-tight text-muted-foreground">{item.hint}</p>
      ) : null}
    </>
  );

  const renderItem = (item: KpiStripItem, mobile: boolean) => {
    if (item.to) {
      return (
        <Link
          key={item.label}
          to={item.to}
          // Drill-down search params vary by destination route.
          search={item.search as never}
          className={shellClass(item, mobile)}
        >
          {body(item)}
        </Link>
      );
    }
    if (item.onClick) {
      return (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          className={shellClass(item, mobile)}
        >
          {body(item)}
        </button>
      );
    }
    return (
      <div key={item.label} className={shellClass(item, mobile)}>
        {body(item)}
      </div>
    );
  };

  return (
    <>
      <div className={cn("grid grid-cols-2 gap-2 sm:hidden", className)}>
        {items.map((item) => renderItem(item, true))}
      </div>

      <div
        className={cn(
          "hidden overflow-x-auto rounded-xl border border-border/70 bg-card shadow-sm sm:block",
          className,
        )}
      >
        <div className="flex min-w-full divide-x divide-border">
          {items.map((item) => renderItem(item, false))}
        </div>
      </div>
    </>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "good" | "bad" | "warn";
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card px-3 py-2 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-base font-bold tabular-nums",
          tone === "good" && "text-success",
          tone === "bad" && "text-error",
          tone === "warn" && "text-warning",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function StickyTable({
  children,
  className,
  maxHeight = "min(70vh, 720px)",
}: {
  children: React.ReactNode;
  className?: string | undefined;
  maxHeight?: string | number;
}) {
  return (
    <div
      className={cn("overflow-auto rounded-lg border border-border bg-card", className)}
      style={maxHeight === "none" ? undefined : { maxHeight }}
    >
      {children}
    </div>
  );
}

export function amountTone(n: number, invert = false): string {
  const bad = invert ? n > 0 : n < 0;
  const good = invert ? n < 0 : n > 0;
  if (bad) return "text-error";
  if (good) return "text-success";
  return "text-foreground";
}

export function varianceTone(
  realised: number,
  planned: number,
  kind: "charge" | "revenue" | "result" = "charge",
): string {
  const gap = realised - planned;
  if (Math.abs(gap) < 1) return "";
  if (kind === "revenue" || kind === "result") {
    return gap >= 0 ? "text-success" : "text-error";
  }
  return gap > 0 ? "text-error" : "text-success";
}

export function varianceBg(
  realised: number,
  planned: number,
  kind: "charge" | "revenue" | "result" = "charge",
): string {
  const gap = realised - planned;
  if (planned === 0 && realised === 0) return "";
  if (Math.abs(gap) < 1) return "";
  if (kind === "revenue" || kind === "result") {
    return gap >= 0 ? "bg-success-subtle" : "bg-error-subtle";
  }
  return gap > 0 ? "bg-error-subtle" : "bg-success-subtle";
}
