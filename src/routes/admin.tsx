import { Link, Navigate, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Briefcase, Wallet } from "lucide-react";
import { useAppAccess } from "@/hooks/useAppAccess";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Administration — RMS" }] }),
  component: AdminHubPage,
});

/**
 * Administration commune : chaque module garde sa gestion des accès
 * (tables et RLS inchangées). Cette page oriente vers la bonne.
 */
function AdminHubPage() {
  const { commerceAdmin } = useAppAccess();
  const { canRead } = useDafPermissions();
  const financeAdmin = canRead("admin");

  const entries = [
    commerceAdmin
      ? {
          to: "/commerce/admin",
          icon: Briefcase,
          title: "Commerce",
          text: "Comptes, accès par module (lecteur / éditeur), paramètres commerce.",
        }
      : null,
    financeAdmin
      ? {
          to: "/finance/reglages",
          icon: Wallet,
          title: "Finance",
          text: "Accès DAF, sociétés, clés Pennylane, paramètres et délais clients.",
        }
      : null,
  ].filter((e): e is NonNullable<typeof e> => e !== null);

  const only = entries.length === 1 ? entries[0] : undefined;
  if (only) return <Navigate to={only.to} replace />;

  return (
    <div className="min-h-dvh bg-background">
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Accueil
        </Link>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Administration</h1>
        {entries.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Votre compte n&apos;a aucun droit d&apos;administration.
          </p>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {entries.map((e) => (
              <Link
                key={e.to}
                to={e.to}
                className="group flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm transition-colors hover:border-primary/50"
              >
                <div className="flex items-center justify-between">
                  <e.icon className="h-5 w-5 text-primary" />
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{e.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{e.text}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
