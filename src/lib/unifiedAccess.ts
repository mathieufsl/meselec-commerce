import {
  COMMERCE_ALL_MODULES,
  COMMERCE_MODULE_LABELS,
  moduleRolesFromAccountRpc,
  type CommerceModule,
  type CommerceModuleRole,
} from "@/lib/commerceModuleRoles";
import {
  DAF_MODULES,
  emptyModuleGrants,
  type DafModuleGrants,
  type DafModuleId,
} from "@/finance/lib/dafModules";
import type { CommerceAccount } from "@/hooks/useCommerceAccounts";
import type { DafAllowedEmail } from "@/finance/lib/dafAccess";

/**
 * Administration unifiée : une seule échelle de droits pour tous les modules.
 * Les droits restent stockés dans leurs tables d'origine (ACL commerce, allowlist DAF).
 */
export type AccessLevel = "none" | "reader" | "editor";

export const ACCESS_LEVELS: AccessLevel[] = ["none", "reader", "editor"];

export const ACCESS_LEVEL_LABEL: Record<AccessLevel, string> = {
  none: "Aucun",
  reader: "Lecteur",
  editor: "Éditeur",
};

/**
 * Stratégie a son propre droit une fois la migration 20261221170000_acl_module_strategie
 * appliquée. Avant, elle suit le module Commerce « admin » (affiché en lecture seule).
 */
export const STRATEGIE_OWN_ACL = true;

export function commerceRoleToLevel(role: CommerceModuleRole | undefined): AccessLevel {
  return role === "editor" ? "editor" : role === "viewer" ? "reader" : "none";
}

export function levelToCommerceRole(level: AccessLevel): CommerceModuleRole {
  return level === "editor" ? "editor" : level === "reader" ? "viewer" : "rien";
}

export type SubModule = { id: string; label: string };

/** Sous-modules propres à Commerce (Stratégie a sa colonne à part). */
export const COMMERCE_SCOPE: CommerceModule[] = COMMERCE_ALL_MODULES.filter((m) => m !== "strategie");

export const COMMERCE_SUBMODULES: SubModule[] = COMMERCE_SCOPE.map((m) => ({
  id: m,
  label: COMMERCE_MODULE_LABELS[m],
}));

export const FINANCE_SUBMODULES: SubModule[] = DAF_MODULES.map((m) => ({
  id: m.id,
  label: m.label,
}));

export type PersonAccess = {
  email: string;
  name: string | null;
  lastSignInAt: string | null;
  /** Compte commerce (allowlist). */
  commerce: {
    listed: boolean;
    userId: string | null;
    hasAuthUser: boolean;
    /** Tous les rôles bruts renvoyés par l'API (y compris modules non affichés). */
    raw: Record<string, string>;
    levels: Record<CommerceModule, AccessLevel>;
  } | null;
  finance: {
    isAdmin: boolean;
    levels: DafModuleGrants;
  } | null;
  /** Niveau Stratégie (propre, ou dérivé de Commerce « admin »). */
  strategie: AccessLevel;
};

export function mergeAccounts(
  commerce: CommerceAccount[] | undefined,
  finance: DafAllowedEmail[] | undefined,
): PersonAccess[] {
  const byEmail = new Map<string, PersonAccess>();
  const get = (email: string) => {
    const key = email.trim().toLowerCase();
    let p = byEmail.get(key);
    if (!p) {
      p = {
        email: key,
        name: null,
        lastSignInAt: null,
        commerce: null,
        finance: null,
        strategie: "none",
      };
      byEmail.set(key, p);
    }
    return p;
  };

  for (const a of commerce ?? []) {
    const p = get(a.email);
    const roles = moduleRolesFromAccountRpc(a.module_roles);
    const levels = Object.fromEntries(
      COMMERCE_ALL_MODULES.map((m) => [m, commerceRoleToLevel(roles[m])]),
    ) as Record<CommerceModule, AccessLevel>;
    p.name = [a.prenom, a.nom].filter(Boolean).join(" ") || null;
    p.lastSignInAt = a.last_sign_in_at;
    p.commerce = {
      listed: true,
      userId: a.user_id,
      hasAuthUser: a.has_auth_user,
      raw: a.module_roles,
      levels,
    };
    const stratRaw = STRATEGIE_OWN_ACL ? a.module_roles["strategie"] : a.module_roles["admin"];
    p.strategie = commerceRoleToLevel(
      stratRaw === "editor" ? "editor" : stratRaw === "viewer" ? "viewer" : "rien",
    );
  }

  for (const f of finance ?? []) {
    const p = get(f.email);
    p.finance = { isAdmin: f.isAdmin, levels: f.modules };
  }

  return [...byEmail.values()].sort((a, b) =>
    (a.name ?? a.email).localeCompare(b.name ?? b.email, "fr"),
  );
}

/** Rôles commerce complets à envoyer, en gardant les modules non affichés tels quels. */
export function commerceRolesWith(
  person: PersonAccess,
  patch: Partial<Record<string, AccessLevel>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(person.commerce?.raw ?? {})) out[k] = v;
  for (const m of COMMERCE_ALL_MODULES) {
    out[m] = levelToCommerceRole(person.commerce?.levels[m] ?? "none");
  }
  for (const [k, lvl] of Object.entries(patch)) {
    if (lvl) out[k] = levelToCommerceRole(lvl);
  }
  return out;
}

export function financeGrantsWith(
  person: PersonAccess,
  patch: Partial<Record<DafModuleId, AccessLevel>>,
): DafModuleGrants {
  return { ...(person.finance?.levels ?? emptyModuleGrants("none")), ...patch };
}

export function allLevels<T extends string>(ids: readonly T[], level: AccessLevel) {
  return Object.fromEntries(ids.map((id) => [id, level])) as Record<T, AccessLevel>;
}

/** Niveau « résumé » d'un module : identique partout, sinon null (mixte). */
export function uniformLevel(levels: AccessLevel[]): AccessLevel | null {
  const first = levels[0];
  if (!first) return null;
  return levels.every((l) => l === first) ? first : null;
}
