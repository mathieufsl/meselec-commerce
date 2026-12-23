// Lance le robot DCE (workflow GitHub Actions « veille-dce.yml ») tout de suite, au lieu
// d'attendre le passage planifié de 7h17, et donne l'état de ses dernières exécutions
// (body { action: "etat" }) pour le suivi dans la page Veille. Appelée par les fonctions serveur de l'app quand
// elles n'ont pas elles-mêmes le jeton : celui-ci est un secret Supabase des Edge Functions.
// Secret : GITHUB_DISPATCH_TOKEN (jeton GitHub, droit « Actions : lecture et écriture »
// sur mathieufsl/rms-commerce).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GITHUB_DEPOT = "mathieufsl/rms-commerce";
const GITHUB_WORKFLOW = "veille-dce.yml";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ lance: false, error: "Méthode non autorisée" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ lance: false, error: "Non authentifié" }, 401);

  // Seul un utilisateur connecté de l'app peut lancer le robot.
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user, error: authErr } = await client.auth.getUser();
  if (authErr || !user?.user) return json({ lance: false, error: "Session invalide" }, 401);

  let collecte = false;
  let parametres: unknown = undefined;
  let action = "lancer";
  try {
    const body = await req.json();
    collecte = body?.collecte === true;
    parametres = body?.parametres;
    if (body?.action === "etat") action = "etat";
  } catch {
    /* corps vide : simple relance */
  }

  const jeton = Deno.env.get("GITHUB_DISPATCH_TOKEN");
  if (!jeton) return json({ lance: false, code: "non_configure" });

  // Suivi : dernières exécutions du robot (en file, en cours, terminées).
  if (action === "etat") {
    const r = await fetch(
      `https://api.github.com/repos/${GITHUB_DEPOT}/actions/workflows/${GITHUB_WORKFLOW}/runs?per_page=6`,
      {
        headers: {
          Authorization: `Bearer ${jeton}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "rms-commerce-veille",
        },
      },
    );
    if (!r.ok) {
      console.error(`[veille-lancer-robot] GitHub ${r.status} : ${await r.text()}`);
      return json({ executions: null, error: `GitHub ${r.status}` });
    }
    const runs = ((await r.json()) as { workflow_runs?: Record<string, unknown>[] }).workflow_runs ?? [];
    return json({
      executions: runs.map((x) => ({
        id: x.id,
        status: x.status,
        conclusion: x.conclusion,
        created_at: x.created_at,
        html_url: x.html_url,
        event: x.event,
      })),
    });
  }

  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_DEPOT}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jeton}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "rms-commerce-veille",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          collecte: collecte ? "true" : "false",
          ...(parametres && typeof parametres === "object"
            ? { parametres: JSON.stringify(parametres) }
            : {}),
        },
      }),
    },
  );
  if (!res.ok) {
    const detail = await res.text();
    console.error(`[veille-lancer-robot] GitHub ${res.status} : ${detail}`);
    return json({ lance: false, error: `GitHub ${res.status}` });
  }
  return json({ lance: true });
});
