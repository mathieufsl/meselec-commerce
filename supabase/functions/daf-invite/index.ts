/**
 * Invite un utilisateur DAF : allowlist + email Auth (lien création mot de passe).
 * Auth : JWT utilisateur avec daf_has_access().
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "POST only" }, 405);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) {
      return json({ error: "Config Supabase incomplète (URL / ANON / SERVICE_ROLE)" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "Non authentifié" }, 401);
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "Session invalide" }, 401);

    const { data: hasAccess, error: accessErr } = await userClient.rpc("daf_has_access");
    if (accessErr) return json({ error: accessErr.message }, 500);
    if (!hasAccess) return json({ error: "Accès DAF requis" }, 403);

    const { data: isAdmin, error: adminErr } = await userClient.rpc("daf_is_admin");
    if (adminErr) return json({ error: adminErr.message }, 500);
    if (!isAdmin) return json({ error: "Droits administrateur requis pour inviter" }, 403);

    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      redirectTo?: string;
      isAdmin?: boolean;
      modules?: Record<string, string>;
    };
    const email = normalizeEmail(body.email ?? "");
    if (!isValidEmail(email)) return json({ error: "Adresse email invalide" }, 400);

    const defaultModules = {
      tresorerie: "editor",
      chantiers: "editor",
      postes: "editor",
      analyses: "editor",
      admin: "editor",
    };
    const modules =
      body.modules && typeof body.modules === "object" ? body.modules : defaultModules;

    const admin = createClient(url, service);
    const { error: allowErr } = await admin.from("daf_allowed_emails").upsert(
      {
        email,
        is_admin: Boolean(body.isAdmin),
        modules,
      },
      { onConflict: "email" },
    );
    if (allowErr) return json({ error: allowErr.message }, 500);

    const redirectTo =
      typeof body.redirectTo === "string" && body.redirectTo.startsWith("http")
        ? body.redirectTo
        : undefined;

    const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
    });

    if (inviteErr) {
      // Déjà inscrit : allowlist OK, on propose un reset.
      if (/already|registered|exists/i.test(inviteErr.message)) {
        const { error: resetErr } = await admin.auth.resetPasswordForEmail(email, {
          redirectTo,
        });
        if (resetErr) {
          return json({
            email,
            invited: false,
            message: `Email autorisé. Compte déjà existant (${inviteErr.message}).`,
          });
        }
        return json({
          email,
          invited: false,
          message: "Email autorisé. Compte déjà existant : lien de réinitialisation envoyé.",
        });
      }
      return json({
        email,
        invited: false,
        message: `Email autorisé, mais invitation Auth échouée : ${inviteErr.message}`,
      });
    }

    return json({
      email,
      invited: true,
      userId: invited.user?.id ?? null,
      message: "Invitation envoyée. La personne reçoit un email pour créer son mot de passe.",
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erreur serveur" }, 500);
  }
});
