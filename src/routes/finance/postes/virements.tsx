import { createFileRoute } from "@tanstack/react-router";
import { SupplierInvoicesWorkspace } from "@/finance/components/daf/SupplierInvoicesWorkspace";

export const Route = createFileRoute("/finance/postes/virements")({
  component: SupplierInvoicesWorkspace,
});
