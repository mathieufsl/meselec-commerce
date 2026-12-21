import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/finance/briefing")({
  beforeLoad: () => {
    throw redirect({ to: "/finance" });
  },
});
