import { Outlet, createFileRoute } from "@tanstack/react-router";
import { CommerceAuthGate } from "@/components/commerce/CommerceAuthGate";

/** Module Commerce : droits par sous-module (commerce_get_my_session). */
export const Route = createFileRoute("/commerce")({
  component: CommerceLayout,
});

function CommerceLayout() {
  return (
    <CommerceAuthGate>
      <Outlet />
    </CommerceAuthGate>
  );
}
