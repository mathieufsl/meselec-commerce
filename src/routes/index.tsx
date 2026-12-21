import { Link, Navigate, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Briefcase, Compass, LogOut, Settings, User, Wallet } from "lucide-react";
import { useAppAccess, type AppModuleId } from "@/hooks/useAppAccess";
import { userDisplayName } from "@/lib/userDisplay";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Accueil — RMS" }] }),
  component: HubPage,
});

const ICONS: Record<AppModuleId, typeof Briefcase> = {
  commerce: Briefcase,
  finance: Wallet,
  strategie: Compass,
};

/** Accueil de l'appli : les modules auxquels le compte a droit. */
function HubPage() {
  const { modules, user, signOut, commerceAdmin, hasFinance } = useAppAccess();

  // Un seul module : on y va directement.
  const only = modules.length === 1 ? modules[0] : undefined;
  if (only) return <Navigate to={only.href} replace />;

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

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">Bonjour</h1>
        <p className="mt-1 text-sm text-muted-foreground">Choisissez un module.</p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {modules.map((m) => {
            const Icon = ICONS[m.id];
            return (
              <Link
                key={m.id}
                to={m.href}
                className="group flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm transition-colors hover:border-primary/50"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{m.label}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
