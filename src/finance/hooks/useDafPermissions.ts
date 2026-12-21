import { useQuery } from "@tanstack/react-query";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { fetchMyGrants } from "@/finance/lib/dafAccess";
import {
  canReadModule,
  canWriteModule,
  emptyModuleGrants,
  type DafGrants,
  type DafModuleId,
} from "@/finance/lib/dafModules";

const FALLBACK: DafGrants = {
  hasAccess: false,
  isAdmin: false,
  modules: emptyModuleGrants("none"),
};

/** Droits modules du compte connecté (lecteur / éditeur / admin). */
export function useDafPermissions() {
  const { session, hasAccess } = useDafAuth();

  const grantsQuery = useQuery({
    queryKey: ["daf-my-grants", session?.user?.id],
    enabled: Boolean(session?.user) && hasAccess,
    queryFn: async () => {
      try {
        return await fetchMyGrants();
      } catch {
        // RPC pas encore déployée : comportement historique (tout éditeur).
        return {
          hasAccess: true,
          isAdmin: true,
          modules: emptyModuleGrants("editor"),
        } satisfies DafGrants;
      }
    },
    staleTime: 60_000,
  });

  const grants =
    grantsQuery.data ??
    (hasAccess
      ? { hasAccess: true, isAdmin: true, modules: emptyModuleGrants("editor") }
      : FALLBACK);

  return {
    grants,
    isAdmin: grants.isAdmin,
    loading: grantsQuery.isLoading && Boolean(session?.user) && hasAccess,
    canRead: (module: DafModuleId) => canReadModule(grants, module),
    canWrite: (module: DafModuleId) => canWriteModule(grants, module),
    refresh: () => grantsQuery.refetch(),
  };
}
