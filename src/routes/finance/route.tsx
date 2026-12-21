import { Outlet, createFileRoute } from "@tanstack/react-router";
import { DafAuthGate } from "@/finance/components/daf/DafAuthGate";
import { CompanySelectionProvider } from "@/finance/lib/companySelection";

/** Module Finance (DAF) : droits par sous-module (daf_my_grants). */
export const Route = createFileRoute("/finance")({
  component: FinanceLayout,
});

function FinanceLayout() {
  return (
    <DafAuthGate>
      <CompanySelectionProvider>
        <Outlet />
      </CompanySelectionProvider>
    </DafAuthGate>
  );
}
