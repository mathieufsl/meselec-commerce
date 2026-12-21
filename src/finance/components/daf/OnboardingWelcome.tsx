import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Building2, LineChart, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STEPS = [
  { icon: Building2, title: "Choisir la société", body: "Sélecteur en haut de page." },
  { icon: RefreshCw, title: "Sync Pennylane", body: "Bouton Actualiser ou Réglages." },
  {
    icon: ShieldCheck,
    title: "Paie & prélèvements",
    body: "Menu Factures → Social / Prélèvements.",
  },
  { icon: LineChart, title: "Contrôler les chiffres", body: "Accueil, Situation, Prévisions." },
] as const;

export function OnboardingWelcome({
  onDismiss,
  onSync,
  syncBusy,
}: {
  onDismiss: () => void;
  onSync: () => void;
  syncBusy: boolean;
}) {
  const [step, setStep] = useState(0);
  const current = STEPS[step]!;
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 rounded-2xl border border-border/70 bg-card p-6 shadow-sm sm:p-8">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Configuration</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Étape {step + 1}/{STEPS.length}
        </p>
      </div>

      <div className="flex gap-2">
        {STEPS.map((s, i) => (
          <div
            key={s.title}
            className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")}
          />
        ))}
      </div>

      <div className="flex gap-4 rounded-xl border border-border/60 bg-muted/30 p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold">{current.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{current.body}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Passer
        </Button>
        <div className="flex gap-2">
          {step === 1 ? (
            <Button variant="outline" size="sm" onClick={onSync} disabled={syncBusy}>
              <RefreshCw className={cn("h-3.5 w-3.5", syncBusy && "animate-spin")} />
              {syncBusy ? "Sync…" : "Sync Pennylane"}
            </Button>
          ) : null}
          {!isLast ? (
            <Button size="sm" onClick={() => setStep((s) => s + 1)}>
              Suivant <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button size="sm" asChild onClick={onDismiss}>
              <Link to="/finance/reglages">
                Réglages <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
