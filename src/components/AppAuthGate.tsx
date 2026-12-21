import { useEffect } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppAccess } from "@/hooks/useAppAccess";
import { saveRedirectPath } from "@/lib/authRedirect";

/**
 * Garde commune : session obligatoire et au moins un module (Commerce ou Finance).
 * Les droits fins restent vérifiés par module : CommerceAuthGate sous /commerce,
 * DafAuthGate sous /finance.
 */
export function AppAuthGate({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const href = useRouterState({ select: (s) => s.location.href });
  const { booting, session, checkingAccess, hasAnyAccess, signOut } = useAppAccess();

  // Mémorise la page protégée demandée pour y revenir après connexion.
  useEffect(() => {
    if (booting || session) return;
    if (pathname === "/login") return;
    saveRedirectPath(href);
  }, [booting, session, pathname, href]);

  if (pathname === "/login") return <>{children}</>;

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
              Connectez-vous avec votre compte pour accéder au pilotage RMS (commerce et
              finance). Pas encore d&apos;accès ? Demandez-le à un administrateur.
            </p>
          </div>
          <Button asChild>
            <Link to="/login">Se connecter</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!hasAnyAccess) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="max-w-md space-y-4 rounded-xl border border-warning/30 bg-card p-6 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-warning" />
          <div>
            <h1 className="text-lg font-semibold">Accès non autorisé</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Le compte <strong>{session.user.email}</strong> n&apos;a accès ni au module
              Commerce ni au module Finance. Contactez un administrateur.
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
