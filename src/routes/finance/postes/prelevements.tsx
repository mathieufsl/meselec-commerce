import { createFileRoute } from "@tanstack/react-router";
import { PostesPrelevementsView } from "@/finance/components/daf/PostesViews";

export const Route = createFileRoute("/finance/postes/prelevements")({
  component: PostesPrelevementsView,
});
