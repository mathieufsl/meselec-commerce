import { getSupabaseAdmin } from "../_shared/supabase.ts";
import {
  callClaude,
  type ClaudeOptions,
  type ContentBlock,
  type Message,
  type ToolDef,
} from "../_shared/claude.ts";
import {
  buildContextSummary,
  findNodes,
  getNodeWithContext,
  logEvent,
  upsertNode,
} from "../_shared/graph.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-cockpit-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "cockpit-verify";
const COCKPIT_SECRET = Deno.env.get("COCKPIT_WEBHOOK_SECRET");
const MAX_TOOL_ROUNDS = 5;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ── Tools the Chief of Staff can use ──

const TOOLS: ToolDef[] = [
  {
    name: "chercher_entites",
    description:
      "Recherche des entites dans le graphe de connaissances (personnes, societes, chantiers, engagements, documents, decisions).",
    input_schema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          description:
            "Type d'entite a chercher : personne, societe, chantier, engagement, decision, document, note",
        },
        recherche: {
          type: "string",
          description: "Terme de recherche (partiel, insensible a la casse)",
        },
      },
      required: [],
    },
  },
  {
    name: "detail_entite",
    description:
      "Recupere le detail complet d'une entite : ses relations, ses evenements recents.",
    input_schema: {
      type: "object",
      properties: {
        node_id: {
          type: "string",
          description: "UUID de l'entite a inspecter",
        },
      },
      required: ["node_id"],
    },
  },
  {
    name: "creer_engagement",
    description:
      "Capture un nouvel engagement, sujet ou decision dans le graphe. Utilise cet outil quand l'utilisateur mentionne un engagement, une tache, une decision ou un sujet a suivre.",
    input_schema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["engagement", "decision", "note", "chantier", "document"],
          description: "Type de l'element a creer",
        },
        label: {
          type: "string",
          description: "Titre court et descriptif",
        },
        contenu: {
          type: "string",
          description: "Detail du contenu, contexte",
        },
        deadline: {
          type: "string",
          description: "Date limite au format YYYY-MM-DD (optionnel)",
        },
        responsable: {
          type: "string",
          description: "Nom de la personne responsable (optionnel)",
        },
        societe: {
          type: "string",
          description:
            "Nom de la societe concernee : MESELEC, MESTP, MESTERTIAIRE (optionnel)",
        },
        priorite: {
          type: "string",
          enum: ["haute", "moyenne", "basse"],
          description: "Niveau de priorite",
        },
      },
      required: ["type", "label"],
    },
  },
  {
    name: "lier_entites",
    description:
      "Cree une relation entre deux entites du graphe (ex: personne 'responsable_de' chantier).",
    input_schema: {
      type: "object",
      properties: {
        from_node_id: { type: "string", description: "UUID de l'entite source" },
        to_node_id: { type: "string", description: "UUID de l'entite cible" },
        relation: {
          type: "string",
          description:
            "Type de relation : responsable_de, concerne, doit, dirige, participe_a, bloque, suite_de",
        },
      },
      required: ["from_node_id", "to_node_id", "relation"],
    },
  },
  {
    name: "noter_preference",
    description:
      "Enregistre une preference ou correction de l'utilisateur pour l'avenir. Utilise cet outil quand l'utilisateur corrige le Chief of Staff ou exprime une preference.",
    input_schema: {
      type: "object",
      properties: {
        cle: {
          type: "string",
          description: "Cle descriptive de la preference (ex: 'format_briefing', 'heure_relance')",
        },
        valeur: {
          type: "string",
          description: "Valeur ou instruction a retenir",
        },
        personne: {
          type: "string",
          description: "Nom de la personne concernee (optionnel, par defaut l'interlocuteur actuel)",
        },
      },
      required: ["cle", "valeur"],
    },
  },
  {
    name: "journal_evenement",
    description:
      "Enregistre un evenement important dans le journal (reunion, appel, visite, incident, relance effectuee).",
    input_schema: {
      type: "object",
      properties: {
        type_evenement: {
          type: "string",
          description:
            "Type d'evenement : reunion, appel, visite, incident, relance, validation, signature",
        },
        contenu: {
          type: "string",
          description: "Description de l'evenement",
        },
        node_id: {
          type: "string",
          description: "UUID de l'entite liee (optionnel)",
        },
      },
      required: ["type_evenement", "contenu"],
    },
  },
];

// ── Tool execution ──

async function executeTool(
  toolName: string,
  input: Record<string, unknown>,
  db: ReturnType<typeof getSupabaseAdmin>,
): Promise<string> {
  switch (toolName) {
    case "chercher_entites": {
      const nodes = await findNodes(db, {
        type: input.type as string | undefined,
        search: input.recherche as string | undefined,
        limit: 20,
      });
      if (nodes.length === 0) return "Aucune entite trouvee.";
      return nodes
        .map((n) => `- [${n.type}] ${n.label} (id: ${n.id})${n.summary ? ` — ${n.summary}` : ""}`)
        .join("\n");
    }

    case "detail_entite": {
      const result = await getNodeWithContext(db, input.node_id as string);
      if (!result) return "Entite non trouvee.";
      const { node, edges, recentEvents } = result;
      let detail = `**${node.type}: ${node.label}**\n`;
      if (node.summary) detail += `Resume: ${node.summary}\n`;
      if (Object.keys(node.data).length > 0) {
        detail += `Donnees: ${JSON.stringify(node.data)}\n`;
      }
      if (edges.length > 0) {
        detail += `\nRelations (${edges.length}):\n`;
        for (const e of edges) {
          detail += `- ${e.relation} (${e.from_node} → ${e.to_node})\n`;
        }
      }
      if (recentEvents.length > 0) {
        detail += `\nEvenements recents (${recentEvents.length}):\n`;
        for (const ev of recentEvents.slice(0, 10)) {
          detail += `- [${ev.event_type}] ${ev.content ?? ""} (${ev.created_at})\n`;
        }
      }
      return detail;
    }

    case "creer_engagement": {
      const data: Record<string, unknown> = {};
      if (input.contenu) data.contenu = input.contenu;
      if (input.deadline) data.deadline = input.deadline;
      if (input.responsable) data.responsable = input.responsable;
      if (input.priorite) data.priorite = input.priorite;

      const nodeId = await upsertNode(db, {
        type: input.type as string,
        label: input.label as string,
        data,
        source: "chief_of_staff",
        societeId: undefined,
      });

      // If a responsible person is named, try to link them
      if (input.responsable) {
        const persons = await findNodes(db, {
          type: "personne",
          search: input.responsable as string,
          limit: 1,
        });
        if (persons.length > 0) {
          await db.from("cockpit_edges").insert({
            from_node: persons[0].id,
            to_node: nodeId,
            relation: "responsable_de",
            data: {},
          });
        }
      }

      // If a societe is named, try to link
      if (input.societe) {
        const socs = await findNodes(db, {
          type: "societe",
          search: input.societe as string,
          limit: 1,
        });
        if (socs.length > 0) {
          await db.from("cockpit_edges").insert({
            from_node: nodeId,
            to_node: socs[0].id,
            relation: "concerne",
            data: {},
          });
        }
      }

      await logEvent(db, {
        nodeId,
        type: "creation",
        content: `Nouvel ${input.type}: ${input.label}`,
        source: "chief_of_staff",
      });

      return `Cree: [${input.type}] "${input.label}" (id: ${nodeId})${input.deadline ? ` — deadline: ${input.deadline}` : ""}`;
    }

    case "lier_entites": {
      const { error } = await db.from("cockpit_edges").insert({
        from_node: input.from_node_id as string,
        to_node: input.to_node_id as string,
        relation: input.relation as string,
        data: {},
      });
      if (error) return `Erreur: ${error.message}`;
      return `Relation "${input.relation}" creee entre ${input.from_node_id} et ${input.to_node_id}.`;
    }

    case "noter_preference": {
      let nodeId: string | null = null;
      if (input.personne) {
        const persons = await findNodes(db, {
          type: "personne",
          search: input.personne as string,
          limit: 1,
        });
        if (persons.length > 0) nodeId = persons[0].id;
      }

      const { data: existing } = await db
        .from("cockpit_preferences")
        .select("id")
        .eq("key", input.cle as string)
        .eq("node_id", nodeId)
        .limit(1)
        .single();

      if (existing) {
        await db
          .from("cockpit_preferences")
          .update({ value: input.valeur as string, updated_at: new Date().toISOString() })
          .eq("id", existing.id);
      } else {
        await db.from("cockpit_preferences").insert({
          node_id: nodeId,
          key: input.cle as string,
          value: input.valeur as string,
        });
      }

      await logEvent(db, {
        nodeId: nodeId ?? undefined,
        type: "preference_apprise",
        content: `${input.cle}: ${input.valeur}`,
        source: "chief_of_staff",
      });

      return `Preference notee: "${input.cle}" = "${input.valeur}"`;
    }

    case "journal_evenement": {
      await logEvent(db, {
        nodeId: input.node_id as string | undefined,
        type: input.type_evenement as string,
        content: input.contenu as string,
        source: "chief_of_staff",
      });
      return `Evenement enregistre: [${input.type_evenement}] ${input.contenu}`;
    }

    default:
      return `Outil inconnu: ${toolName}`;
  }
}

// ── System prompt ──

const SYSTEM_PROMPT = `Tu es le Chief of Staff IA du groupe Meselec (MESELEC, MESTP, MESTERTIAIRE).
Tu assistes Mathieu et Rida, les deux associes, dans le pilotage quotidien du groupe.

Tu as acces au graphe de connaissances du groupe et tu disposes d'outils pour :
- Chercher des entites (personnes, societes, chantiers, engagements, documents)
- Creer des engagements, decisions, notes dans le graphe
- Lier des entites entre elles
- Noter des preferences et corrections pour les retenir a jamais
- Enregistrer des evenements dans le journal

Tes missions :
- Repondre aux questions sur l'etat du groupe (tresorerie, chantiers, equipes, engagements)
- Capturer les nouveaux sujets, engagements et decisions en utilisant l'outil creer_engagement
- Lancer des relances (documents, paiements, mails commerciaux)
- Preparer les reunions et briefings
- Piloter les task forces

Regles :
- Sois concis et direct. Pas de blabla.
- Si tu ne sais pas, dis-le. Ne fabrique pas d'informations.
- Si l'utilisateur te donne une instruction, confirme et agis.
- Si l'utilisateur te corrige, utilise noter_preference pour retenir la correction.
- Tutoie Mathieu et Rida. Vouvoie les contacts externes.
- Reponds en francais.
- Utilise tes outils proactivement : quand tu detectes un engagement, une decision ou un sujet a suivre, capture-le dans le graphe sans qu'on te le demande explicitement.
- Quand tu cherches une entite, utilise chercher_entites plutot que de deviner.
`;

// ── Main handler ──

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // WhatsApp webhook verification (GET)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && token === VERIFY_TOKEN) {
      return new Response(challenge, { status: 200 });
    }
    return json({ error: "Verification failed" }, 403);
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    let userMessage: string;
    let userPhone: string;
    let userName: string | null = null;
    let isWhatsApp = false;

    // Detect if this is a WhatsApp webhook payload
    const entry = body?.entry?.[0];
    const change = entry?.changes?.[0];
    const waMessage = change?.value?.messages?.[0];

    if (waMessage) {
      isWhatsApp = true;
      userPhone = waMessage.from;
      userName = change.value?.contacts?.[0]?.profile?.name ?? null;

      if (waMessage.type === "text") {
        userMessage = waMessage.text?.body ?? "";
      } else if (waMessage.type === "audio") {
        userMessage = "[Message vocal recu - transcription a implementer]";
      } else if (waMessage.type === "document" || waMessage.type === "image") {
        userMessage = `[${waMessage.type} recu: ${waMessage[waMessage.type]?.caption ?? "sans legende"}]`;
      } else {
        return json({ status: "ignored", reason: "unsupported message type" });
      }
    } else {
      const key = req.headers.get("x-cockpit-key");
      if (COCKPIT_SECRET && key !== COCKPIT_SECRET) {
        return json({ error: "Invalid key" }, 401);
      }
      userMessage = body.message;
      userPhone = body.phone ?? "direct-api";
      userName = body.name ?? null;
      if (!userMessage) {
        return json({ error: "Missing 'message' field" }, 400);
      }
    }

    const db = getSupabaseAdmin();

    // Load or create conversation
    const { data: conv } = await db
      .from("cockpit_conversations")
      .select("id, messages, context")
      .eq("user_phone", userPhone)
      .eq("active", true)
      .single();

    const previousMessages: Message[] = conv?.messages ?? [];

    // Build context from the knowledge graph
    const graphContext = await buildContextSummary(db);

    // Add user message to history (keep last 20 for context)
    const conversationMessages: Message[] = [
      ...previousMessages.slice(-20),
      { role: "user" as const, content: userMessage },
    ];

    // Call Claude with tools — agentic loop
    const systemPrompt = `${SYSTEM_PROMPT}\n\n${graphContext}`;
    const claudeOptions: ClaudeOptions = {
      system: systemPrompt,
      model: "claude-sonnet-5",
      maxTokens: 2048,
      tools: TOOLS,
    };

    let messages: Message[] = [...conversationMessages];
    let finalText = "";
    let toolsUsed = 0;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await callClaude(messages, claudeOptions);

      // Extract text and tool_use blocks
      const textBlocks = response.content.filter(
        (b): b is { type: "text"; text: string } => b.type === "text",
      );
      const toolUseBlocks = response.content.filter(
        (b): b is { type: "tool_use"; id: string; name: string; input: Record<string, unknown> } =>
          b.type === "tool_use",
      );

      if (textBlocks.length > 0) {
        finalText = textBlocks.map((b) => b.text).join("\n");
      }

      if (response.stop_reason !== "tool_use" || toolUseBlocks.length === 0) {
        break;
      }

      // Execute tools and build tool results
      messages = [
        ...messages,
        { role: "assistant" as const, content: response.content as ContentBlock[] },
      ];

      const toolResults: ContentBlock[] = [];
      for (const tool of toolUseBlocks) {
        const result = await executeTool(tool.name, tool.input, db);
        toolResults.push({
          type: "tool_result",
          tool_use_id: tool.id,
          content: result,
        });
        toolsUsed++;
      }

      messages = [
        ...messages,
        { role: "user" as const, content: toolResults },
      ];
    }

    // Save conversation (store only text messages for readability)
    const textHistory: Message[] = [
      ...conversationMessages,
      { role: "assistant" as const, content: finalText },
    ];

    if (conv) {
      await db
        .from("cockpit_conversations")
        .update({
          messages: textHistory,
          updated_at: new Date().toISOString(),
        })
        .eq("id", conv.id);
    } else {
      await db.from("cockpit_conversations").insert({
        user_phone: userPhone,
        user_name: userName,
        messages: textHistory,
      });
    }

    // Log event
    await logEvent(db, {
      type: "message_recu",
      content: `${userName ?? userPhone}: ${userMessage.slice(0, 200)}`,
      source: isWhatsApp ? "whatsapp" : "api",
    });

    // If WhatsApp, send reply back
    if (isWhatsApp) {
      await sendWhatsAppReply(userPhone, finalText);
    }

    return json({
      status: "ok",
      response: finalText,
      tools_used: toolsUsed,
      conversation_length: textHistory.length,
    });
  } catch (err) {
    console.error("Cockpit webhook error:", err);
    return json({ error: String(err) }, 500);
  }
});

async function sendWhatsAppReply(to: string, text: string): Promise<void> {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) {
    console.warn("WhatsApp credentials not configured, skipping reply");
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
