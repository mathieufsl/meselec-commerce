import { Link, useRouterState } from "@tanstack/react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { useEffect } from "react";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { Button } from "@/components/ui/button";
import { hydrateDafStoresFromCloud } from "@/finance/lib/dafCloudSnapshots";

export function DafAuthGate({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { booting, session, hasAccess, checkingAccess, signOut } = useDafAuth();

  useEffect(() => {
    if (!session || !hasAccess) return;
    void hydrateDafStoresFromCloud().catch(() => {
      /* offline / RLS : on garde le localStorage */
    });
  }, [session, hasAccess]);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  if (booting || checkingAccess) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Connexion…
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="max-w-md space-y-4 rounded-xl border bg-card p-6 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-primary" />
          <div>
            <h1 className="text-lg font-semibold">Connexion requise</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Le pilotage DAF est protégé. Connectez-vous avec un compte autorisé (allowlist
              finance).
            </p>
          </div>
          <Button asChild>
            <Link to="/login">Se connecter</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="max-w-md space-y-4 rounded-xl border border-warning/30 bg-card p-6 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-warning" />
          <div>
            <h1 className="text-lg font-semibold">Accès non autorisé</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Le compte <strong>{session.user.email}</strong> n&apos;est pas dans la liste DAF.
              Demandez à un admin de vous ajouter dans{" "}
              <strong>Réglages → Accès</strong>.
            </p>
          </div>
          <Button variant="outline" onClick={() => void signOut()}>
            Changer de compte
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
