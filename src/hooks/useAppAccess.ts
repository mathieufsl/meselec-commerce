import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { getCommerceDefaultLandingPath } from "@/lib/commerceModuleRoles";

export type AppModuleId = "commerce" | "finance" | "strategie";

export type AppModule = {
  id: AppModuleId;
  label: string;
  description: string;
  href: string;
};

/**
 * Accès agrégé de l'appli fusionnée : une seule session Supabase, deux listes
 * d'accès inchangées (commerce_* et daf_allowed_emails, RLS comprises).
 * Un compte entre dans l'appli s'il a au moins un des deux modules.
 */
export function useAppAccess() {
  const commerce = useCommerceAuth();
  const finance = useDafAuth();

  const hasCommerce = commerce.hasAccess && commerce.modules.length > 0;
  const hasFinance = finance.hasAccess;

  const modules: AppModule[] = [];
  if (hasCommerce) {
    modules.push({
      id: "commerce",
      label: "Commerce",
      description: "Appels d'offres, veille, prospection, catalogues BPU, fournisseurs, CE",
      href: getCommerceDefaultLandingPath(commerce.modules),
    });
  }
  if (hasFinance) {
    modules.push({
      id: "finance",
      label: "Finance",
      description: "Trésorerie, chantiers, factures & charges, analyses",
      href: "/finance",
    });
  }

  const commerceAdmin = commerce.hasModule("admin");
  if (commerceAdmin) {
    modules.push({
      id: "strategie",
      label: "Stratégie",
      description: "Plan 2026-2032 : modèle d'équilibre, trajectoire et versions",
      href: "/strategie",
    });
  }

  return {
    session: commerce.session,
    user: commerce.user,
    booting: commerce.booting || finance.booting,
    checkingAccess: commerce.checkingAccess || finance.checkingAccess,
    hasCommerce,
    hasFinance,
    hasAnyAccess: commerce.hasAccess || finance.hasAccess,
    commerceAdmin: commerce.hasModule("admin") || commerce.canManageAccounts,
    modules,
    signOut: commerce.signOut,
  };
}
