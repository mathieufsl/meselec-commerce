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
 * Un compte entre dans l'appli s'il a au moins un module (Commerce, Finance ou Stratégie).
 * Stratégie est le module ACL commerce « strategie ».
 */
export function useAppAccess() {
  const commerce = useCommerceAuth();
  const finance = useDafAuth();

  // Stratégie est un module à part : elle ne suffit pas à ouvrir Commerce.
  const commerceModules = commerce.modules.filter((m) => m !== "strategie");
  const hasCommerce = commerce.hasAccess && commerceModules.length > 0;
  const hasFinance = finance.hasAccess;

  const modules: AppModule[] = [];
  if (hasCommerce) {
    modules.push({
      id: "commerce",
      label: "Commerce",
      description: "Appels d'offres, veille, prospection, catalogues BPU, fournisseurs, CE",
      href: getCommerceDefaultLandingPath(commerceModules),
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

  if (commerce.hasModule("strategie")) {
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
