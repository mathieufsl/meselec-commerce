import { supabase } from "@/integrations/supabase/client";
import {
  emptyModuleGrants,
  normalizeModuleGrants,
  type DafGrants,
  type DafModuleGrants,
} from "@/finance/lib/dafModules";

export type DafAllowedEmail = {
  email: string;
  createdAt: string | null;
  isAdmin: boolean;
  modules: DafModuleGrants;
};

type DbClient = {
  from: (table: string) => {
    select: (cols: string) => {
      order: (
        col: string,
        opts?: { ascending?: boolean },
      ) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
    insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
    update: (row: Record<string, unknown>) => {
      eq: (
        col: string,
        value: string,
      ) => Promise<{ error: { message: string } | null }>;
    };
    delete: () => {
      eq: (
        col: string,
        value: string,
      ) => Promise<{ error: { message: string } | null }>;
    };
  };
  functions: {
    invoke: (
      name: string,
      opts: { body: Record<string, unknown> },
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function db(): DbClient {
  return supabase as unknown as DbClient;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function mapRow(row: Record<string, unknown>): DafAllowedEmail {
  return {
    email: String(row.email ?? ""),
    createdAt: (row.created_at as string | null) ?? null,
    isAdmin: Boolean(row.is_admin),
    modules: normalizeModuleGrants(row.modules),
  };
}

export async function fetchMyGrants(): Promise<DafGrants> {
  const { data, error } = await db().rpc("daf_my_grants");
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  return {
    hasAccess: Boolean(raw.hasAccess),
    isAdmin: Boolean(raw.isAdmin),
    modules: normalizeModuleGrants(raw.modules),
  };
}

export async function listAllowedEmails(): Promise<DafAllowedEmail[]> {
  const { data, error } = await db()
    .from("daf_allowed_emails")
    .select("email, created_at, is_admin, modules")
    .order("email", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? data : [];
  return rows
    .map((row) => mapRow(row as Record<string, unknown>))
    .filter((r) => r.email);
}

export type UpsertAccessInput = {
  email: string;
  isAdmin?: boolean;
  modules?: DafModuleGrants;
};

export async function addAllowedEmail(
  emailRaw: string,
  opts?: { isAdmin?: boolean; modules?: DafModuleGrants },
): Promise<string> {
  const email = normalizeEmail(emailRaw);
  if (!isValidEmail(email)) throw new Error("Adresse email invalide.");
  const modules = opts?.modules ?? emptyModuleGrants("editor");
  const { error } = await db().from("daf_allowed_emails").insert({
    email,
    is_admin: Boolean(opts?.isAdmin),
    modules,
  });
  if (error) {
    if (/duplicate|unique/i.test(error.message)) {
      throw new Error("Cet email est déjà dans la liste d'accès.");
    }
    throw new Error(error.message);
  }
  return email;
}

export async function updateAllowedEmailAccess(
  emailRaw: string,
  patch: { isAdmin?: boolean; modules?: DafModuleGrants },
): Promise<void> {
  const email = normalizeEmail(emailRaw);
  const row: Record<string, unknown> = {};
  if (patch.isAdmin != null) row.is_admin = patch.isAdmin;
  if (patch.modules) row.modules = patch.modules;
  if (!Object.keys(row).length) return;
  const { error } = await db().from("daf_allowed_emails").update(row).eq("email", email);
  if (error) throw new Error(error.message);
}

export async function removeAllowedEmail(emailRaw: string): Promise<void> {
  const email = normalizeEmail(emailRaw);
  const { error } = await db().from("daf_allowed_emails").delete().eq("email", email);
  if (error) throw new Error(error.message);
}

/**
 * Ajoute l'email à l'allowlist et envoie une invitation Auth (lien pour créer le mot de passe).
 * Requiert la Edge Function `daf-invite` déployée.
 */
export async function inviteDafUser(
  emailRaw: string,
  opts?: { isAdmin?: boolean; modules?: DafModuleGrants },
): Promise<{ email: string; invited: boolean; message: string }> {
  const email = normalizeEmail(emailRaw);
  if (!isValidEmail(email)) throw new Error("Adresse email invalide.");
  const modules = opts?.modules ?? emptyModuleGrants("editor");
  const { data, error } = await db().functions.invoke("daf-invite", {
    body: {
      email,
      redirectTo: `${window.location.origin}/login`,
      isAdmin: Boolean(opts?.isAdmin),
      modules,
    },
  });
  if (error) throw new Error(error.message);
  const payload = (data ?? {}) as {
    email?: string;
    invited?: boolean;
    message?: string;
    error?: string;
  };
  if (payload.error) throw new Error(payload.error);
  return {
    email: payload.email ?? email,
    invited: Boolean(payload.invited),
    message: payload.message ?? "Invitation envoyée.",
  };
}
