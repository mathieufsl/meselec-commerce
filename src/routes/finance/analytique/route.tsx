import { createFileRoute, Link, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/finance/components/daf/AppShell";
import { SectionTabsBar, sectionTabClass } from "@/finance/components/daf/Mobile";
import {
  ANALYTIQUE_DEFAULT_HREF,
  ANALYTIQUE_PAGE_TITLES,
  ANALYTIQUE_SECTIONS,
  analytiqueSectionFromPath,
} from "@/finance/lib/analytiqueNav";

export const Route = createFileRoute("/finance/analytique")({
  beforeLoad: ({ location }) => {
    if (
      location.pathname === "/finance/analytique" ||
      location.pathname === "/finance/analytique/"
    ) {
      throw redirect({ to: ANALYTIQUE_DEFAULT_HREF });
    }
  },
  component: AnalytiqueLayout,
});

function AnalytiqueLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const section = analytiqueSectionFromPath(pathname);
  const isBudget = section?.id === "budget";
  const title = section ? ANALYTIQUE_PAGE_TITLES[section.id] : "Analyses";

  return (
    <AppShell title={title} flush={isBudget} headerSlot={isBudget}>
      <div
        className={
          isBudget ? "flex h-full min-h-0 flex-col px-3 pb-3 pt-0 sm:px-6 lg:px-0 lg:pb-0" : ""
        }
      >
        <SectionTabsBar>
          {ANALYTIQUE_SECTIONS.map((item) => (
            <Link key={item.id} to={item.to} className={sectionTabClass(section?.id === item.id)}>
              {item.label}
            </Link>
          ))}
        </SectionTabsBar>
        <div className={isBudget ? "min-h-0 flex-1 overflow-hidden" : ""}>
          <Outlet />
        </div>
      </div>
    </AppShell>
  );
}
