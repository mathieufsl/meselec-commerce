import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export type Node = {
  id: string;
  type: string;
  label: string;
  data: Record<string, unknown>;
  summary: string | null;
};

export type Edge = {
  id: string;
  from_node: string;
  to_node: string;
  relation: string;
  data: Record<string, unknown>;
};

export type Event = {
  id: string;
  node_id: string | null;
  event_type: string;
  content: string | null;
  data: Record<string, unknown>;
  source: string;
  created_at: string;
};

export async function findNodes(
  db: SupabaseClient,
  opts: { type?: string; search?: string; limit?: number },
): Promise<Node[]> {
  let q = db.from("cockpit_nodes").select("id, type, label, data, summary").eq("archived", false);
  if (opts.type) q = q.eq("type", opts.type);
  if (opts.search) q = q.ilike("label", `%${opts.search}%`);
  q = q.order("updated_at", { ascending: false }).limit(opts.limit ?? 50);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

export async function getNodeWithContext(
  db: SupabaseClient,
  nodeId: string,
): Promise<{ node: Node; edges: Edge[]; recentEvents: Event[] } | null> {
  const { data: node, error: ne } = await db
    .from("cockpit_nodes")
    .select("id, type, label, data, summary")
    .eq("id", nodeId)
    .single();
  if (ne || !node) return null;

  const { data: edgesOut } = await db
    .from("cockpit_edges")
    .select("id, from_node, to_node, relation, data")
    .or(`from_node.eq.${nodeId},to_node.eq.${nodeId}`)
    .eq("active", true)
    .limit(50);

  const { data: events } = await db
    .from("cockpit_events")
    .select("id, node_id, event_type, content, data, source, created_at")
    .eq("node_id", nodeId)
    .order("created_at", { ascending: false })
    .limit(20);

  return {
    node,
    edges: edgesOut ?? [],
    recentEvents: events ?? [],
  };
}

export async function buildContextSummary(db: SupabaseClient): Promise<string> {
  const { data: nodes } = await db
    .from("cockpit_nodes")
    .select("type, label, summary")
    .eq("archived", false)
    .order("updated_at", { ascending: false })
    .limit(200);

  if (!nodes || nodes.length === 0) return "Le graphe est vide.";

  const byType: Record<string, string[]> = {};
  for (const n of nodes) {
    const t = n.type;
    if (!byType[t]) byType[t] = [];
    byType[t].push(n.summary ? `${n.label}: ${n.summary}` : n.label);
  }

  let ctx = "=== CONTEXTE DU GRAPHE ===\n\n";
  for (const [type, items] of Object.entries(byType)) {
    ctx += `## ${type} (${items.length})\n`;
    ctx += items.join("\n") + "\n\n";
  }

  const { data: recentEvents } = await db
    .from("cockpit_events")
    .select("event_type, content, source, created_at")
    .order("created_at", { ascending: false })
    .limit(30);

  if (recentEvents && recentEvents.length > 0) {
    ctx += "## Evenements recents\n";
    for (const e of recentEvents) {
      ctx += `- [${e.event_type}] ${e.content ?? "(pas de detail)"} (${e.source}, ${e.created_at})\n`;
    }
  }

  const { data: prefs } = await db
    .from("cockpit_preferences")
    .select("node_id, key, value")
    .limit(100);

  if (prefs && prefs.length > 0) {
    ctx += "\n## Preferences apprises\n";
    for (const p of prefs) {
      ctx += `- ${p.key}: ${p.value}\n`;
    }
  }

  return ctx;
}

export async function logEvent(
  db: SupabaseClient,
  event: {
    nodeId?: string;
    edgeId?: string;
    type: string;
    content?: string;
    data?: Record<string, unknown>;
    source?: string;
  },
): Promise<void> {
  await db.from("cockpit_events").insert({
    node_id: event.nodeId ?? null,
    edge_id: event.edgeId ?? null,
    event_type: event.type,
    content: event.content ?? null,
    data: event.data ?? {},
    source: event.source ?? "systeme",
  });
}

export async function upsertNode(
  db: SupabaseClient,
  node: {
    type: string;
    label: string;
    data?: Record<string, unknown>;
    source?: string;
    societeId?: string;
  },
): Promise<string> {
  const { data: existing } = await db
    .from("cockpit_nodes")
    .select("id")
    .eq("type", node.type)
    .ilike("label", node.label)
    .eq("archived", false)
    .limit(1)
    .single();

  if (existing) {
    await db
      .from("cockpit_nodes")
      .update({ data: node.data ?? {}, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await db
    .from("cockpit_nodes")
    .insert({
      type: node.type,
      label: node.label,
      data: node.data ?? {},
      source: node.source ?? "systeme",
      societe_id: node.societeId ?? null,
    })
    .select("id")
    .single();

  if (error) throw error;
  return inserted.id;
}
