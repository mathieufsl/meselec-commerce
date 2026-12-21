import { createFileRoute } from "@tanstack/react-router";
import { PostesTvaView } from "@/finance/components/daf/PostesViews";

export const Route = createFileRoute("/finance/postes/tva")({
  component: PostesTvaView,
});
