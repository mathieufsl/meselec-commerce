import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import type { DafStore } from "@/finance/lib/dafTypes";

export type SetupStepId = "sync" | "social" | "prelevements" | "solde";

export type SetupStep = {
  id: SetupStepId;
  label: string;
  to: string;
  done: boolean;
};

export function buildSetupSteps(store: DafStore): SetupStep[] {
  const synced =
    Boolean(store.lastSyncAt) || store.clientInvoices.length > 0 || store.bankBalance !== 0;
  const socialConfigured =
    store.payrollLines.length > 0 ||
    store.payrollAssumptions.urssafRate > 0 ||
    store.payrollAssumptions.mutuelleRate > 0;
  const prelevements = store.recurringPayments.length > 0;
  const solde =
    store.tresoOpeningBalance !== 0 ||
    (store.bankBalance !== 0 && store.tresoOpeningBalance === store.bankBalance);

  return [
    { id: "sync", label: "Importer Pennylane", to: "/finance/reglages", done: synced },
    {
      id: "social",
      label: "Configurer la paie",
      to: "/finance/postes/social",
      done: socialConfigured,
    },
    {
      id: "prelevements",
      label: "Saisir les prélèvements",
      to: "/finance/postes/prelevements",
      done: prelevements,
    },
    { id: "solde", label: "Solde d’ouverture", to: "/finance/forecast", done: solde },
  ];
}

export function isStoreEmptyForOnboarding(store: DafStore): boolean {
  return store.bankBalance === 0 && store.clientInvoices.length === 0 && !store.lastSyncAt;
}

export function SetupProgressBar({ store }: { store: DafStore }) {
  const steps = buildSetupSteps(store);
  const next = steps.find((s) => !s.done);
  if (!next) return null;

  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="border-b border-border/60 bg-muted/20 px-3 py-2 sm:px-6">
      <Link
        to={next.to}
        className="mx-auto flex w-full max-w-[1920px] items-center justify-between gap-3 rounded-lg px-1 py-0.5 hover:bg-muted/50"
      >
        <p className="truncate text-xs font-medium text-foreground">
          {doneCount}/{steps.length} · {next.label}
        </p>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
          Ouvrir <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </Link>
    </div>
  );
}
