import { createFileRoute } from "@tanstack/react-router";
import { PostesCcaView } from "@/finance/components/daf/PostesViews";

export const Route = createFileRoute("/finance/postes/cca")({
  component: PostesCcaView,
});
