import { createFileRoute } from "@tanstack/react-router";
import { AnalytiquePnlTcdView } from "@/finance/components/daf/analytique/AnalytiqueTabViews";

export const Route = createFileRoute("/finance/analytique/pnl-tcd")({
  component: AnalytiquePnlTcdView,
});
