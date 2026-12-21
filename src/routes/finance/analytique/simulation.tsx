import { createFileRoute } from "@tanstack/react-router";
import { AnalytiqueSimulationView } from "@/finance/components/daf/analytique/AnalytiqueTabViews";

export const Route = createFileRoute("/finance/analytique/simulation")({
  component: AnalytiqueSimulationView,
});
