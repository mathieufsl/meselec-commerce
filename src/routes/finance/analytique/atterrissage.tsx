import { createFileRoute } from "@tanstack/react-router";
import { AnalytiqueAtterrissageView } from "@/finance/components/daf/analytique/AnalytiqueTabViews";

export const Route = createFileRoute("/finance/analytique/atterrissage")({
  component: AnalytiqueAtterrissageView,
});
