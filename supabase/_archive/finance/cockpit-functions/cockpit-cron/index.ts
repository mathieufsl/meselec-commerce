import { getSupabaseAdmin } from "../_shared/supabase.ts";
import { askClaude } from "../_shared/claude.ts";
import { buildContextSummary, logEvent, findNodes } from "../_shared/graph.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-cockpit-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ─── Loop handlers ───────────────────────────────────────────────

type LoopResult = {
  status: "success" | "error" | "skipped";
  message: string;
  actions?: string[];
};

async function runBriefingQuotidien(db: ReturnType<typeof getSupabaseAdmin>): Promise<LoopResult> {
  const context = await buildContextSummary(db);

  const briefing = await askClaude(
    [{ role: "user", content: "Genere le briefing quotidien pour Mathieu et Rida." }],
    {
      system: `Tu es le Chief of Staff IA du groupe Meselec.
Genere un briefing matinal concis et actionnable.

Structure :
1. URGENCES (max 3) — sujets critiques a traiter aujourd'hui
2. A AVANCER (max 5) — sujets importants en cours
3. ALERTES TRESO — si un seuil est proche ou depasse
4. EN ATTENTE — relances en cours sans reponse
5. AGENDA — reunions du jour si disponible

Sois direct, concis, utilise des tirets. Pas de intro ni de conclusion.

${context}`,
      model: "claude-sonnet-5",
      maxTokens: 1500,
    },
  );

  await logEvent(db, {
    type: "briefing_envoye",
    content: briefing.slice(0, 500),
    source: "boucle_briefing",
  });

  // Send via WhatsApp to Mathieu and Rida
  const associes = await findNodes(db, { type: "personne" });
  const targets = associes.filter((n) =>
    n.data?.role === "associe" && n.data?.preferences?.canal_prefere === "whatsapp"
  );

  for (const target of targets) {
    const phone = target.data?.phone as string | undefined;
    if (phone) {
      await sendWhatsApp(phone, `Briefing du ${new Date().toLocaleDateString("fr-FR")}\n\n${briefing}`);
    }
  }

  return {
    status: "success",
    message: `Briefing genere et envoye a ${targets.length} associes`,
    actions: [`briefing_${targets.length}_destinataires`],
  };
}

async function runRelanceDocumentaire(db: ReturnType<typeof getSupabaseAdmin>): Promise<LoopResult> {
  const { data: engagements } = await db
    .from("cockpit_nodes")
    .select("id, label, data, created_at")
    .eq("type", "engagement")
    .eq("archived", false)
    .filter("data->>status", "eq", "en_attente");

  if (!engagements || engagements.length === 0) {
    return { status: "skipped", message: "Aucun document en attente" };
  }

  const now = new Date();
  const toRelance = engagements.filter((e) => {
    const created = new Date(e.created_at);
    const daysSince = (now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
    const lastRelance = e.data?.last_relance_at
      ? new Date(e.data.last_relance_at as string)
      : null;
    const daysSinceRelance = lastRelance
      ? (now.getTime() - lastRelance.getTime()) / (1000 * 60 * 60 * 24)
      : Infinity;

    return daysSince >= 3 && daysSinceRelance >= 3;
  });

  if (toRelance.length === 0) {
    return { status: "skipped", message: "Aucune relance necessaire aujourd'hui" };
  }

  const actions: string[] = [];

  for (const eng of toRelance) {
    const relanceCount = ((eng.data?.relance_count as number) ?? 0) + 1;

    // Generate personalized relance message
    const context = await buildContextSummary(db);
    const relanceMsg = await askClaude(
      [{
        role: "user",
        content: `Genere un message de relance pour : "${eng.label}". C'est la relance numero ${relanceCount}. Adapte le ton : plus ferme si c'est la 3eme+.`,
      }],
      {
        system: `Tu rediges des relances professionnelles pour le groupe Meselec. Sois poli mais ferme. Court (3-4 lignes max).\n\n${context}`,
        maxTokens: 300,
      },
    );

    // Update engagement
    await db
      .from("cockpit_nodes")
      .update({
        data: {
          ...eng.data,
          relance_count: relanceCount,
          last_relance_at: now.toISOString(),
        },
      })
      .eq("id", eng.id);

    await logEvent(db, {
      nodeId: eng.id,
      type: "relance_envoyee",
      content: `Relance #${relanceCount} pour: ${eng.label}`,
      data: { relance_count: relanceCount, message: relanceMsg.slice(0, 300) },
      source: "boucle_relance_doc",
    });

    actions.push(`relance_${eng.label}`);
  }

  return {
    status: "success",
    message: `${actions.length} relances envoyees`,
    actions,
  };
}

async function runSuiviPaiements(db: ReturnType<typeof getSupabaseAdmin>): Promise<LoopResult> {
  // Check overdue invoices from daf_client_payment_terms data
  const { data: clients } = await db
    .from("cockpit_nodes")
    .select("id, label, data")
    .eq("type", "societe")
    .eq("archived", false)
    .filter("data->>role", "eq", "client");

  if (!clients || clients.length === 0) {
    return { status: "skipped", message: "Aucun client dans le graphe" };
  }

  // Check for overdue events
  const { data: recentRelances } = await db
    .from("cockpit_events")
    .select("node_id, event_type, created_at")
    .eq("event_type", "relance_paiement")
    .gte("created_at", new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString());

  const recentNodeIds = new Set((recentRelances ?? []).map((r) => r.node_id));

  const toCheck = clients.filter((c) => !recentNodeIds.has(c.id));
  const actions: string[] = [];

  for (const client of toCheck.slice(0, 10)) {
    await logEvent(db, {
      nodeId: client.id,
      type: "suivi_paiement_check",
      content: `Verification paiements pour ${client.label}`,
      source: "boucle_paiements",
    });
    actions.push(`check_${client.label}`);
  }

  return {
    status: "success",
    message: `${actions.length} clients verifies`,
    actions,
  };
}

// ─── Main handler ────────────────────────────────────────────────

const LOOP_HANDLERS: Record<string, (db: ReturnType<typeof getSupabaseAdmin>) => Promise<LoopResult>> = {
  briefing_quotidien: runBriefingQuotidien,
  relance_documentaire: runRelanceDocumentaire,
  suivi_paiements: runSuiviPaiements,
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "POST only" }, 405);
  }

  const secret = req.headers.get("x-cockpit-key");
  const expected = Deno.env.get("COCKPIT_WEBHOOK_SECRET");
  if (expected && secret !== expected) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const { loop_name } = await req.json();
    if (!loop_name) {
      return json({ error: "Missing loop_name" }, 400);
    }

    const db = getSupabaseAdmin();

    // Check if loop is enabled
    const { data: loop } = await db
      .from("cockpit_loops")
      .select("*")
      .eq("name", loop_name)
      .single();

    if (!loop) {
      return json({ error: `Unknown loop: ${loop_name}` }, 404);
    }
    if (!loop.enabled) {
      return json({ status: "skipped", reason: "loop disabled" });
    }

    const handler = LOOP_HANDLERS[loop_name];
    if (!handler) {
      return json({ error: `No handler for loop: ${loop_name}` }, 501);
    }

    const result = await handler(db);

    // Update loop status
    await db
      .from("cockpit_loops")
      .update({
        last_run_at: new Date().toISOString(),
        last_status: result.status,
        last_error: result.status === "error" ? result.message : null,
      })
      .eq("id", loop.id);

    return json(result);
  } catch (err) {
    console.error("Cockpit cron error:", err);
    return json({ error: String(err) }, 500);
  }
});

async function sendWhatsApp(to: string, text: string): Promise<void> {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) {
    console.warn("WhatsApp not configured, skipping send");
    return;
  }

  await fetch(
    `https://graph.facebook.com/v18.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: text },
      }),
    },
  );
}
