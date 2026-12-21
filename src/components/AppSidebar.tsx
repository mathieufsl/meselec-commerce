import { useState, useSyncExternalStore } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  ChevronDown,
  Compass,
  HardHat,
  Home,
  LayoutDashboard,
  PanelLeft,
  PanelLeftClose,
  RotateCw,
  Settings,
  Sun,
  Wallet,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { MeselecAppLogoSwitcher } from "@/components/MeselecAppLogoSwitcher";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/hooks/useAppAccess";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { COMMERCE_NAV } from "@/lib/commerceNav";
import { STRAT_SECTIONS, stratSectionFromHash } from "@/lib/strategieNav";
import { cn } from "@/lib/utils";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import {
  ANALYTIQUE_DEFAULT_HREF,
  ANALYTIQUE_SECTIONS,
  isAnalytiquePath,
} from "@/finance/lib/analytiqueNav";
import { isPostesPath, POSTES_DEFAULT_HREF, POSTES_SECTIONS } from "@/finance/lib/postesNav";

/* ------------------------------------------------------------------ */
/* État replié/déplié, partagé par les shells Commerce et Finance.     */
/* ------------------------------------------------------------------ */

const COLLAPSED_KEY = "rms-sidebar-collapsed";
const LEGACY_FINANCE_KEY = "meselec-finance-sidebar-collapsed";
const listeners = new Set<() => void>();

function readCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY) ?? localStorage.getItem(LEGACY_FINANCE_KEY);
    return raw === "1";
  } catch {
    return false;
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const toggle = () => {
    try {
      localStorage.setItem(COLLAPSED_KEY, readCollapsed() ? "0" : "1");
    } catch {
      /* stockage indisponible : l'état ne sera pas mémorisé */
    }
    listeners.forEach((l) => l());
  };
  return [collapsed, toggle];
}

/** Marge du contenu principal à côté du panneau (bureau). */
export function sidebarOffsetClass(collapsed: boolean): string {
  return collapsed ? "lg:ml-14" : "lg:ml-56";
}

/* ------------------------------------------------------------------ */
/* Éléments du panneau                                                 */
/* ------------------------------------------------------------------ */

function linkClass(active: boolean, collapsed: boolean, disabled = false) {
  return cn(
    "relative flex w-full items-center gap-2.5 rounded-lg text-sm font-medium transition-colors duration-150",
    collapsed ? "h-9 w-9 justify-center px-0" : "h-9 px-2.5",
    disabled
      ? "cursor-default text-white/50"
      : active
        ? "bg-white/20 text-white shadow-sm before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-white"
        : "text-white/85 hover:bg-white/15 hover:text-white",
  );
}

function NavLink({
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
      aria-label={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={linkClass(active, collapsed)}
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={2.6} />
      {!collapsed ? <span className="truncate">{label}</span> : null}
      {badge ? (
        <span
          className={cn(
            "rounded-full bg-white px-1.5 text-[10px] font-bold leading-4 text-primary",
            collapsed ? "absolute -right-1 -top-1" : "ml-auto",
          )}
        >
          {badge > 9 ? "9+" : badge}
        </span>
      ) : null}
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

function Accordion({
  label,
  icon: Icon,
  active,
  collapsed,
  defaultHref,
  items,
  pathname,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  collapsed: boolean;
  defaultHref: string;
  items: ReadonlyArray<{ to: string; label: string }>;
  pathname: string;
}) {
  const [open, setOpen] = useState(active);
  if (collapsed) {
    return <NavLink to={defaultHref} label={label} icon={Icon} active={active} collapsed />;
  }
  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(linkClass(active, false), "justify-between")}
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
        <div className="ml-3 mt-1 space-y-0.5 border-l border-white/20 pl-2">
          {items.map((item) => {
            const itemActive = pathname === item.to || pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex min-h-8 items-center rounded-md px-2 text-[13px] transition-colors",
                  itemActive
                    ? "bg-white/20 font-semibold text-white"
                    : "text-white/75 hover:bg-white/10 hover:text-white",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function Section({ title, collapsed }: { title: string; collapsed: boolean }) {
  if (collapsed) {
    return <div className="rms-sidebar-divider my-2 w-8 border-t" aria-hidden />;
  }
  return (
    <p className="px-2.5 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-white/60 first:pt-1">
      {title}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* Panneau commun                                                      */
/* ------------------------------------------------------------------ */

const FINANCE_ANALYSES_EXTRA = [
  { to: "/finance/situation", label: "Situation" },
  { to: "/finance/forecast", label: "Prévisions" },
] as const;

function isPrefix(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Panneau de gauche commun à toute l'appli (bureau) : Commerce, Finance et
 * Stratégie dans une seule liste, chaque entrée filtrée par les droits du compte.
 */
export function AppSidebar({ financeBadge }: { financeBadge?: number | undefined }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hash = useRouterState({ select: (s) => s.location.hash });
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const { resolvedTheme, setTheme } = useTheme();
  const { hasCommerce, hasFinance } = useAppAccess();
  const { hasModule } = useCommerceAuth();
  const { canRead } = useDafPermissions();

  const commerceItems = hasCommerce ? COMMERCE_NAV.filter((i) => hasModule(i.module)) : [];
  // Même règle que la page et la base (strat_plan_*) : module Administration de Commerce.
  const showStrategie = hasModule("admin");
  const showHome = [hasCommerce, hasFinance, showStrategie].filter(Boolean).length > 1;

  const analysesItems = [...FINANCE_ANALYSES_EXTRA, ...ANALYTIQUE_SECTIONS];
  const analysesActive =
    isAnalytiquePath(pathname) ||
    isPrefix(pathname, "/finance/situation") ||
    isPrefix(pathname, "/finance/forecast");

  return (
    <aside
      className={cn(
        "rms-sidebar fixed bottom-0 left-0 top-0 z-40 hidden transition-[width] duration-200 lg:flex",
        collapsed ? "w-14" : "w-56",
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
              aria-label="Replier le panneau"
            >
              <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={2.4} />
            </Button>
          ) : null}
        </div>

        <ScrollArea className={cn("flex-1 py-3", collapsed ? "px-1.5" : "px-2")}>
          <nav
            className={cn("flex flex-col", collapsed ? "items-center space-y-2" : "space-y-1")}
            aria-label="Navigation principale"
          >
            {showHome ? (
              <NavLink
                to="/"
                label="Accueil RMS"
                icon={Home}
                active={pathname === "/"}
                collapsed={collapsed}
              />
            ) : null}

            {commerceItems.length > 0 ? (
              <>
                <Section title="Commerce" collapsed={collapsed} />
                {commerceItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    label={item.label}
                    icon={item.icon}
                    active={
                      item.exact
                        ? pathname === item.to || pathname === `${item.to}/`
                        : isPrefix(pathname, item.to)
                    }
                    collapsed={collapsed}
                  />
                ))}
              </>
            ) : null}

            {hasFinance ? (
              <>
                <Section title="Finance" collapsed={collapsed} />
                <NavLink
                  to="/finance"
                  label="Tableau de bord"
                  icon={LayoutDashboard}
                  active={pathname === "/finance" || pathname === "/finance/"}
                  collapsed={collapsed}
                  badge={financeBadge}
                />
                {canRead("tresorerie") ? (
                  <NavLink
                    to="/finance/tresorerie"
                    label="Gestion tréso"
                    icon={Waves}
                    active={isPrefix(pathname, "/finance/tresorerie")}
                    collapsed={collapsed}
                  />
                ) : null}
                {canRead("chantiers") ? (
                  <NavLink
                    to="/finance/chantiers"
                    label="Chantiers"
                    icon={HardHat}
                    active={isPrefix(pathname, "/finance/chantiers")}
                    collapsed={collapsed}
                  />
                ) : null}
                {canRead("postes") ? (
                  <Accordion
                    label="Factures"
                    icon={Wallet}
                    active={isPostesPath(pathname)}
                    collapsed={collapsed}
                    defaultHref={POSTES_DEFAULT_HREF}
                    items={POSTES_SECTIONS}
                    pathname={pathname}
                  />
                ) : null}
                {canRead("analyses") ? (
                  <Accordion
                    label="Analyses"
                    icon={BarChart3}
                    active={analysesActive}
                    collapsed={collapsed}
                    defaultHref={ANALYTIQUE_DEFAULT_HREF}
                    items={analysesItems}
                    pathname={pathname}
                  />
                ) : null}
                {canRead("admin") ? (
                  <NavLink
                    to="/finance/reglages"
                    label="Réglages"
                    icon={Settings}
                    active={isPrefix(pathname, "/finance/reglages")}
                    collapsed={collapsed}
                  />
                ) : null}
              </>
            ) : null}

            {showStrategie ? (
              <>
                <Section title="Stratégie" collapsed={collapsed} />
                <NavLink
                  to="/strategie"
                  label="Stratégie"
                  icon={Compass}
                  active={isPrefix(pathname, "/strategie")}
                  collapsed={collapsed}
                />
                {!collapsed && isPrefix(pathname, "/strategie") ? (
                  <div className="ml-3 mt-1 space-y-0.5 border-l border-white/20 pl-2">
                    {STRAT_SECTIONS.map((s) => {
                      const sectionActive = stratSectionFromHash(hash) === s.id;
                      return (
                        <Link
                          key={s.id}
                          to="/strategie"
                          hash={s.id}
                          resetScroll={false}
                          className={cn(
                            "flex min-h-8 items-center rounded-md px-2 text-[13px] transition-colors",
                            sectionActive
                              ? "bg-white/20 font-semibold text-white"
                              : "text-white/75 hover:bg-white/10 hover:text-white",
                          )}
                        >
                          {s.label}
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </>
            ) : null}
          </nav>
        </ScrollArea>

        <div className="rms-sidebar-divider border-t p-1.5">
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
                    onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                    aria-label="Changer de thème"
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
                    aria-label="Actualiser"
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
                  aria-label={collapsed ? "Déplier le panneau" : "Replier le panneau"}
                >
                  {collapsed ? (
                    <PanelLeft className="h-3.5 w-3.5" strokeWidth={2.4} />
                  ) : (
                    <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={2.4} />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{collapsed ? "Déplier" : "Replier"}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </aside>
  );
}
