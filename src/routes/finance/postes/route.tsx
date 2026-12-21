import { createFileRoute, Link, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/finance/components/daf/AppShell";
import { SectionTabsBar, sectionTabClass } from "@/finance/components/daf/Mobile";
import {
  POSTES_DEFAULT_HREF,
  POSTES_SECTIONS,
  postesSectionFromPath,
} from "@/finance/lib/postesNav";

export const Route = createFileRoute("/finance/postes")({
  beforeLoad: ({ location }) => {
    if (location.pathname === "/finance/postes" || location.pathname === "/finance/postes/") {
      throw redirect({ to: POSTES_DEFAULT_HREF });
    }
  },
  component: PostesLayout,
});

function PostesLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const section = postesSectionFromPath(pathname);
  const fillViewport =
    pathname.startsWith("/finance/postes/clients") ||
    pathname.startsWith("/finance/postes/virements");

  return (
    <AppShell
      title={section?.label ?? "Postes"}
      contentClassName={fillViewport ? "flex flex-col lg:overflow-hidden" : undefined}
    >
      <SectionTabsBar>
        {POSTES_SECTIONS.map((item) => (
          <Link key={item.id} to={item.to} className={sectionTabClass(section?.id === item.id)}>
            {item.label}
          </Link>
        ))}
      </SectionTabsBar>
      {fillViewport ? (
        <div className="min-h-0 lg:h-full lg:flex-1 lg:overflow-hidden">
          <Outlet />
        </div>
      ) : (
        <Outlet />
      )}
    </AppShell>
  );
}
