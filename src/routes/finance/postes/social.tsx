import { createFileRoute } from "@tanstack/react-router";
import { PostesSocialView } from "@/finance/components/daf/PostesViews";

export const Route = createFileRoute("/finance/postes/social")({
  component: PostesSocialView,
});
