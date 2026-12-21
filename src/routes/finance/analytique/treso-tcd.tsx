import { createFileRoute } from "@tanstack/react-router";
import { AnalytiqueTresoTcdView } from "@/finance/components/daf/analytique/AnalytiqueTabViews";

export const Route = createFileRoute("/finance/analytique/treso-tcd")({
  component: AnalytiqueTresoTcdView,
});
