import { Link, Navigate, createFileRoute } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { LogOut, Settings, User } from "lucide-react";
import { CommerceHubPanel, FinanceHubPanel, StrategieHubPanel } from "@/components/hub/HubPanels";
import { useAppAccess, type AppModuleId } from "@/hooks/useAppAccess";
import { userDisplayName } from "@/lib/userDisplay";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Accueil — RMS" }] }),
  component: HubPage,
});

/** Accueil de l'appli : un tableau de bord par module auquel le compte a droit. */
function HubPage() {
  const { modules, user, signOut, commerceAdmin, hasFinance } = useAppAccess();

  // Un seul module : on y va directement.
  const only = modules.length === 1 ? modules[0] : undefined;
  if (only) return <Navigate to={only.href} replace />;

  const has = (id: AppModuleId) => modules.some((m) => m.id === id);
  const firstName = user ? (userDisplayName(user) || "").split(" ")[0] : "";
  const today = format(new Date(), "EEEE d MMMM", { locale: fr });

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex items-center justify-between border-b bg-card px-4 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <img src="/logo-rms.png" alt="" width={32} height={32} className="h-8 w-8" />
          <span className="text-base font-semibold">RMS</span>
        </div>
        <div className="flex items-center gap-1 text-sm">
          <Link
            to="/profil"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <User className="h-4 w-4" />
            <span className="hidden sm:inline">{user ? userDisplayName(user) : "Profil"}</span>
          </Link>
          {commerceAdmin || hasFinance ? (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Administration</span>
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Bonjour{firstName ? ` ${firstName}` : ""}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              L'essentiel de chaque module, {today}.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          {has("commerce") ? <CommerceHubPanel /> : null}
          {has("finance") ? <FinanceHubPanel /> : null}
          {has("strategie") ? <StrategieHubPanel /> : null}
        </div>
      </main>
    </div>
  );
}
