import { Badge } from "@/components/ui/badge";
import type { ProspectionCommuneState } from "@/lib/prospection/api";
import { STATUS_OPTIONS, prospectionStatusBadgeClass } from "@/lib/prospection/ui";
import { cn } from "@/lib/utils";

export type ProspectionStatusTab = "all" | ProspectionCommuneState["status"];

export type ProspectionStatusTabItem = {
  id: ProspectionStatusTab;
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
};

export function buildProspectionStatusTabs({
  statusCounts,
  statusTab,
  onSelectTab,
}: {
  statusCounts: Record<ProspectionStatusTab, number>;
  statusTab: ProspectionStatusTab;
  onSelectTab: (tab: ProspectionStatusTab) => void;
}): ProspectionStatusTabItem[] {
  return [
    {
      id: "all",
      label: "Tous",
      count: statusCounts.all,
      selected: statusTab === "all",
      onClick: () => onSelectTab("all"),
    },
    ...STATUS_OPTIONS.map((opt) => ({
      id: opt.value,
      label: opt.label,
      count: statusCounts[opt.value],
      selected: statusTab === opt.value,
      onClick: () => onSelectTab(opt.value),
    })),
  ];
}

export function ProspectionStatusTabsDesktop({ tabs }: { tabs: ProspectionStatusTabItem[] }) {
  return (
    <div className="flex flex-wrap gap-1 pb-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={tab.onClick}
          className={cn(
            "flex items-center gap-2 rounded-t-sm px-4 py-2 text-sm font-medium transition-colors",
            tab.selected
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
          )}
        >
          {tab.label}
          <Badge
            variant={tab.selected ? "secondary" : "outline"}
            className={cn("text-xs tabular-nums", prospectionStatusBadgeClass(tab.id))}
          >
            {tab.count}
          </Badge>
        </button>
      ))}
    </div>
  );
}

export function ProspectionStatusTabsMobileScroll({ tabs }: { tabs: ProspectionStatusTabItem[] }) {
  return (
    <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={tab.onClick}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors",
            tab.selected
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground active:bg-muted",
          )}
        >
          {tab.label}
          <span className="tabular-nums opacity-70">{tab.count}</span>
        </button>
      ))}
    </div>
  );
}
