import { enforceRateLimit } from "../_shared/rateLimit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-daf-bridge-key, x-pennylane-api-key",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const SOCIETE_CODE_RE = /^[A-Z0-9_]{2,32}$/;
const PENNYLANE_BASE = "https://app.pennylane.com/api/external/v2";

type ListPage = {
  items?: unknown[];
  has_more?: boolean;
  next_cursor?: string | null;
};

/** Clé Pennylane fournie par le client pour cette requête (prioritaire sur Deno.env). */
let requestPennylaneKey: string | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function requireBridgeKey(req: Request): string | null {
  const expected = Deno.env.get("DAF_BRIDGE_SECRET")?.trim();
  if (!expected) return "DAF_BRIDGE_SECRET manquant";
  const provided = req.headers.get("x-daf-bridge-key")?.trim();
  if (!provided || provided !== expected) return "Clé bridge invalide";
  return null;
}

function pennylaneEnvName(societe: string): string {
  return societe === "MESELEC" ? "PENNYLANE_API_KEY" : `PENNYLANE_${societe}_API_KEY`;
}

/** Une Company API token par société (header client ou secret Edge). */
function pickApiKey(societe: string): string | null {
  if (requestPennylaneKey) return requestPennylaneKey;
  return Deno.env.get(pennylaneEnvName(societe))?.trim() || null;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function pennylaneGet(pathnameWithQuery: string, societe: string): Promise<unknown> {
  const apiKey = pickApiKey(societe);
  if (!apiKey) {
    const envName = pennylaneEnvName(societe);
    throw new Error(`Clé Pennylane manquante (${envName}) pour ${societe}`);
  }
  const pathname = pathnameWithQuery.split("?")[0] ?? pathnameWithQuery;
  let attempt = 0;
  const maxAttempts = 8;

  while (true) {
    attempt += 1;
    const resp = await fetch(`${PENNYLANE_BASE}${pathnameWithQuery}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    const raw = await resp.text();

    if (resp.status === 429 && attempt < maxAttempts) {
      const retryAfter = Number.parseFloat(resp.headers.get("retry-after") || "");
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.ceil(retryAfter * 1000)
          : Math.min(8000, 500 * 2 ** (attempt - 1));
      await sleep(waitMs);
      continue;
    }

    if (!resp.ok)
      throw new Error(`Pennylane ${pathname} HTTP ${resp.status}: ${raw.slice(0, 280)}`);
    try {
      return JSON.parse(raw);
    } catch {
      return { raw };
    }
  }
}

async function pennylaneFetchAll(
  pathname: string,
  societe: string,
  opts?: { maxPages?: number; limit?: number; extraParams?: Record<string, string> },
): Promise<{ items: unknown[]; pages: number; hasMore: boolean }> {
  const maxPages = opts?.maxPages ?? 20;
  const limit = opts?.limit ?? 100;
  const items: unknown[] = [];
  let cursor: string | null = null;
  let hasMore = true;
  let pages = 0;

  while (hasMore && pages < maxPages) {
    if (pages > 0) await sleep(250);
    const params = new URLSearchParams({ limit: String(limit), ...(opts?.extraParams ?? {}) });
    if (cursor) params.set("cursor", cursor);
    const page = (await pennylaneGet(`${pathname}?${params}`, societe)) as ListPage;
    items.push(...(page.items ?? []));
    hasMore = page.has_more === true;
    cursor = page.next_cursor ?? null;
    pages += 1;
    if (!cursor) hasMore = false;
  }

  return { items, pages, hasMore };
}

function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function monthBounds(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${monthKey}-01`,
    end: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

function snapshotLines(raw: Record<string, unknown>): unknown[] {
  const official = Array.isArray(raw.rows) ? raw.rows : [];
  if (official.length > 0) return official;
  if (Array.isArray(raw.draft_rows)) return raw.draft_rows;
  if (Array.isArray(raw.draftRows)) return raw.draftRows;
  return [];
}

function caProjeteSnapshotsHaveLines(items: unknown[]): boolean {
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if (snapshotLines(item as Record<string, unknown>).length > 0) return true;
  }
  return false;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function suiviRestGet(pathname: string, search: Record<string, string>): Promise<unknown[]> {
  const suiviUrl = Deno.env.get("SUIVI_SUPABASE_URL")?.trim();
  const serviceKey = Deno.env.get("SUIVI_SERVICE_ROLE_KEY")?.trim();
  if (!suiviUrl || !serviceKey) return [];

  const url = new URL(`/rest/v1/${pathname}`, suiviUrl);
  for (const [k, v] of Object.entries(search)) url.searchParams.set(k, v);

  const response = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: "application/json",
    },
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Suivi REST ${pathname} HTTP ${response.status}: ${raw.slice(0, 280)}`);
  }
  const payload = JSON.parse(raw) as unknown;
  return Array.isArray(payload) ? payload : [];
}

/** Brouillon CA projeté depuis les saisies Suivi (si service-role dispo). */
async function synthesizeCaProjeteFromSaisiesRest(): Promise<unknown | null> {
  const monthCandidates = [
    currentMonthKey(),
    currentMonthKey(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth() - 1, 1))),
  ];

  for (const monthKey of monthCandidates) {
    const totals = new Map<string, number>();
    try {
      const factu = await suiviRestGet("finance_suivi_facturation_saisies", {
        select: "chantier_id,facturation_au,facturation_fdm",
        mois: `eq.${monthKey}`,
      });
      for (const row of factu as Array<Record<string, unknown>>) {
        const id = typeof row.chantier_id === "string" ? row.chantier_id : "";
        const total = round2(
          (Number(row.facturation_au) || 0) + (Number(row.facturation_fdm) || 0),
        );
        if (!id || !(total > 0.005)) continue;
        totals.set(id, round2((totals.get(id) ?? 0) + total));
      }
    } catch (err) {
      console.warn("[daf-bridge] saisies facturation:", (err as Error).message);
    }

    if (totals.size === 0) {
      try {
        const { start, end } = monthBounds(monthKey);
        const daily = await suiviRestGet("finance_ca_projete_saisies", {
          select: "chantier_id,montant_ht",
          and: `(date.gte.${start},date.lte.${end})`,
        });
        for (const row of daily as Array<Record<string, unknown>>) {
          const id = typeof row.chantier_id === "string" ? row.chantier_id : "";
          const montant = Number(row.montant_ht);
          if (!id || !Number.isFinite(montant) || !(montant > 0.005)) continue;
          totals.set(id, round2((totals.get(id) ?? 0) + montant));
        }
      } catch (err) {
        console.warn("[daf-bridge] saisies ca projeté:", (err as Error).message);
      }
    }

    if (totals.size === 0) continue;

    const ids = [...totals.keys()];
    let chantiers: Array<Record<string, unknown>> = [];
    try {
      chantiers = await suiviRestGet("chantiers", {
        select:
          "id,client,lieu,numero_affaire,numero_devis,type_intervention,montant_devis,montant_bdc,montant_facture,cout_estime,heures_estimees,facture_factorisee,statut_devis,statut_bdc,statut_facture,date_debut_reel",
        id: `in.(${ids.join(",")})`,
      });
    } catch (err) {
      console.warn("[daf-bridge] chantiers meta:", (err as Error).message);
    }
    const byId = new Map(chantiers.map((c) => [String(c.id), c]));

    const rows = ids.map((id) => {
      const c = byId.get(id) ?? { id };
      const montantBdc = Number(c.montant_bdc);
      const montantDevisRaw = Number(c.montant_devis);
      const montantDevis = Number.isFinite(montantBdc)
        ? montantBdc
        : Number.isFinite(montantDevisRaw)
          ? montantDevisRaw
          : null;
      const montantFactureRaw = Number(c.montant_facture);
      const cout = Number(c.cout_estime);
      const heures = Number(c.heures_estimees);
      const statut =
        (typeof c.statut_facture === "string" && c.statut_facture) ||
        (typeof c.statut_bdc === "string" && c.statut_bdc) ||
        (typeof c.statut_devis === "string" && c.statut_devis) ||
        (c.date_debut_reel ? "En cours" : "");
      return {
        id: `${id}:projete`,
        projectId: id,
        projectLabel:
          (typeof c.numero_affaire === "string" && c.numero_affaire.trim()) ||
          (typeof c.numero_devis === "string" && c.numero_devis.trim()) ||
          `Affaire ${id.slice(0, 8)}…`,
        client: (typeof c.client === "string" && c.client.trim()) || "Sans client",
        lieu: typeof c.lieu === "string" ? c.lieu : null,
        secteur: typeof c.type_intervention === "string" ? c.type_intervention : null,
        statutProjet: statut,
        rowType: "projete",
        total: totals.get(id) ?? 0,
        montantDevis,
        montantFacture: Number.isFinite(montantFactureRaw) ? montantFactureRaw : null,
        coutCible: Number.isFinite(cout) ? cout : null,
        joursBudget: Number.isFinite(heures) ? heures : null,
        factorable:
          c.facture_factorisee === true ? true : c.facture_factorisee === false ? false : null,
      };
    });

    return {
      month_key: monthKey,
      rows: [],
      draft_rows: rows,
      refreshed_at: new Date().toISOString(),
      validated_at: null,
      source: "saisies_fallback",
    };
  }

  return null;
}

/**
 * Snapshot CA projeté Suivi.
 * Préfère le daf-bridge Suivi (admin), sinon REST service-role.
 * Inclut draft_rows ; repli saisies si snapshots vides.
 */
async function fetchLatestSuiviCaProjete(): Promise<unknown[]> {
  try {
    const viaBridge = await fetchSuiviBridge("ca-projete", "MESELEC");
    if (Array.isArray(viaBridge) && caProjeteSnapshotsHaveLines(viaBridge)) return viaBridge;
  } catch (err) {
    console.warn("[daf-bridge] ca-projete via Suivi bridge:", (err as Error).message);
  }

  try {
    const snapshots = await suiviRestGet("finance_ca_projete_snapshots", {
      select: "month_key,rows,draft_rows,refreshed_at,validated_at",
      order: "month_key.desc",
      limit: "12",
    });
    if (caProjeteSnapshotsHaveLines(snapshots)) return snapshots;
  } catch (err) {
    console.warn("[daf-bridge] ca-projete via REST:", (err as Error).message);
  }

  try {
    const synthesized = await synthesizeCaProjeteFromSaisiesRest();
    if (synthesized) return [synthesized];
  } catch (err) {
    console.warn("[daf-bridge] ca-projete saisies fallback:", (err as Error).message);
  }

  return [];
}

/** Relais vers le daf-bridge Suivi (masse salariale, demandes d'achat). */
async function fetchSuiviBridge(
  endpoint: string,
  societe: string,
  params: Record<string, string | null> = {},
): Promise<unknown> {
  const suiviUrl = Deno.env.get("SUIVI_SUPABASE_URL")?.trim();
  const serviceKey = Deno.env.get("SUIVI_SERVICE_ROLE_KEY")?.trim();
  const bridgeKey =
    Deno.env.get("SUIVI_DAF_BRIDGE_KEY")?.trim() || Deno.env.get("DAF_BRIDGE_SECRET")?.trim();
  if (!suiviUrl || !bridgeKey) {
    throw new Error("SUIVI_SUPABASE_URL / SUIVI_DAF_BRIDGE_KEY manquants");
  }

  const url = new URL("/functions/v1/daf-bridge", suiviUrl);
  url.searchParams.set("endpoint", endpoint);
  url.searchParams.set("societe", societe);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);

  const headers: Record<string, string> = {
    "x-daf-bridge-key": bridgeKey,
    Accept: "application/json",
  };
  if (serviceKey) {
    headers.apikey = serviceKey;
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  const response = await fetch(url, { headers });
  const raw = await response.text();
  let payload: { success?: boolean; error?: string; data?: unknown } = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    // réponse non JSON : on remonte le texte brut ci-dessous
  }
  if (!response.ok || payload.success === false) {
    throw new Error(
      `Suivi ${endpoint} HTTP ${response.status}: ${(payload.error || raw).slice(0, 280)}`,
    );
  }
  return payload.data;
}

function monthPeriodBounds(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) throw new Error(`month_key invalide: ${monthKey}`);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${monthKey}-01`,
    end: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

function lastNMonthKeys(n: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

async function fetchTrialBalanceMonth(
  societe: string,
  monthKey: string,
): Promise<{ month_key: string; rows: unknown[]; error: string | null; refreshed_at: string }> {
  const refreshed_at = new Date().toISOString();
  try {
    const { start, end } = monthPeriodBounds(monthKey);
    // Balance générale (pas auxiliaire) : même source que le « Résultat » Pennylane
    // sur Révision → Balance générale (classes 6/7).
    const { items } = await pennylaneFetchAll("/trial_balance", societe, {
      maxPages: 50,
      limit: 1000,
      extraParams: {
        period_start: start,
        period_end: end,
        is_auxiliary: "false",
      },
    });
    return { month_key: monthKey, rows: items, error: null, refreshed_at };
  } catch (err) {
    return {
      month_key: monthKey,
      rows: [],
      error: (err as Error).message,
      refreshed_at,
    };
  }
}

function customerLabel(c: Record<string, unknown>): string {
  return (
    (typeof c.name === "string" && c.name) ||
    (typeof c.company_name === "string" && c.company_name) ||
    (typeof c.legal_name === "string" && c.legal_name) ||
    [c.first_name, c.last_name]
      .filter((x) => typeof x === "string")
      .join(" ")
      .trim() ||
    `Client #${c.id}`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "GET") return jsonResponse({ success: false, error: "GET requis" }, 405);

  const limited = await enforceRateLimit(req, {
    prefix: "daf-bridge",
    limit: 120,
    windowMs: 60_000,
    corsHeaders,
    identifierMode: "ip",
  });
  if (limited) return limited.response;

  const bridgeError = requireBridgeKey(req);
  if (bridgeError) return jsonResponse({ success: false, error: bridgeError }, 401);

  requestPennylaneKey = req.headers.get("x-pennylane-api-key")?.trim() || null;

  try {
    const url = new URL(req.url);
    const endpoint = (url.searchParams.get("endpoint") || "").trim();
    const societe = (url.searchParams.get("societe") || "MESELEC").trim().toUpperCase();

    if (!endpoint)
      return jsonResponse({ success: false, error: "Query param endpoint requis" }, 400);
    if (!SOCIETE_CODE_RE.test(societe)) {
      return jsonResponse({ success: false, error: `Code société invalide: ${societe}` }, 400);
    }

    if (endpoint === "masse-salariale") {
      if (societe !== "MESELEC") {
        return jsonResponse({ success: true, data: { employes: [], months: [] } });
      }
      const from = (url.searchParams.get("from") || "").trim();
      if (from && !/^\d{4}-\d{2}$/.test(from)) {
        return jsonResponse({ success: false, error: "from doit être YYYY-MM" }, 400);
      }
      const data = await fetchSuiviBridge("masse-salariale", societe, {
        from: from || null,
        months: url.searchParams.get("months"),
      });
      return jsonResponse({ success: true, data });
    }

    if (endpoint === "demandes-achat") {
      if (societe !== "MESELEC") {
        return jsonResponse({ success: true, data: { demandes: [] } });
      }
      const data = await fetchSuiviBridge("demandes-achat", societe);
      return jsonResponse({ success: true, data });
    }

    // Avant la clé Pennylane : le CA projeté vient uniquement de Suivi.
    if (endpoint === "ca-projete") {
      if (societe !== "MESELEC") {
        return jsonResponse({ success: true, data: [] });
      }
      const data = await fetchLatestSuiviCaProjete();
      return jsonResponse({ success: true, data });
    }

    if (!pickApiKey(societe)) {
      return jsonResponse(
        {
          success: false,
          error: `Clé Pennylane manquante (${pennylaneEnvName(societe)}) pour ${societe}`,
        },
        400,
      );
    }

    if (endpoint === "trial-balance") {
      const month = (url.searchParams.get("month") || "").trim();
      const yearNow = new Date().getFullYear();
      const monthsParam = Number.parseInt(url.searchParams.get("months") || "0", 10);
      // Par défaut : tous les mois de l'année civile en cours (aligné home Pennylane).
      const monthsCount =
        Number.isFinite(monthsParam) && monthsParam > 0
          ? Math.max(1, Math.min(24, monthsParam))
          : new Date().getMonth() + 1;

      if (month) {
        if (!/^\d{4}-\d{2}$/.test(month)) {
          return jsonResponse({ success: false, error: "month doit être YYYY-MM" }, 400);
        }
        const data = await fetchTrialBalanceMonth(societe, month);
        return jsonResponse({ success: true, data });
      }

      // Mois calendaires de l'année (janv. → mois courant) si pas de override.
      const monthKeys =
        Number.isFinite(monthsParam) && monthsParam > 0
          ? lastNMonthKeys(monthsCount)
          : Array.from({ length: monthsCount }, (_, i) => {
              const m = i + 1;
              return `${yearNow}-${String(m).padStart(2, "0")}`;
            });
      const data: Awaited<ReturnType<typeof fetchTrialBalanceMonth>>[] = [];
      for (const key of monthKeys) {
        if (data.length > 0) await sleep(400);
        data.push(await fetchTrialBalanceMonth(societe, key));
      }
      return jsonResponse({ success: true, data });
    }

    if (endpoint === "client-invoices") {
      const maxPagesParam = Number.parseInt(url.searchParams.get("max_pages") || "15", 10);
      const maxPages = Number.isFinite(maxPagesParam)
        ? Math.max(1, Math.min(50, maxPagesParam))
        : 15;
      const refreshed_at = new Date().toISOString();

      const invoicesRes = await pennylaneFetchAll("/customer_invoices", societe, {
        maxPages,
        limit: 100,
      });
      await sleep(400);
      const customersRes = await pennylaneFetchAll("/customers", societe, {
        maxPages,
        limit: 100,
      });

      const customers_by_id: Record<string, string> = {};
      for (const raw of customersRes.items) {
        if (!raw || typeof raw !== "object") continue;
        const c = raw as Record<string, unknown>;
        if (c.id == null) continue;
        customers_by_id[String(c.id)] = customerLabel(c);
      }

      return jsonResponse({
        success: true,
        data: {
          invoices: invoicesRes.items.filter(
            (item) => item && typeof item === "object" && (item as { id?: unknown }).id != null,
          ),
          customers_by_id,
          refreshed_at,
          meta: {
            invoice_pages: invoicesRes.pages,
            customer_pages: customersRes.pages,
          },
        },
      });
    }

    if (endpoint === "client-invoice") {
      const id = (url.searchParams.get("id") || "").trim();
      if (!id) {
        return jsonResponse({ success: false, error: "id facture requis" }, 400);
      }
      if (!/^\d+$/.test(id)) {
        return jsonResponse({ success: false, error: "id facture invalide" }, 400);
      }
      const data = await pennylaneGet(`/customer_invoices/${id}`, societe);
      return jsonResponse({ success: true, data });
    }

    if (endpoint === "supplier-invoices") {
      const maxPagesParam = Number.parseInt(url.searchParams.get("max_pages") || "15", 10);
      const maxPages = Number.isFinite(maxPagesParam)
        ? Math.max(1, Math.min(50, maxPagesParam))
        : 15;
      const sortParam = (url.searchParams.get("sort") || "-id").trim();
      const sort = ["id", "-id", "date", "-date"].includes(sortParam) ? sortParam : "-id";
      // open_only : uniquement les factures non soldées (fusion côté client sans tout relire).
      const openOnly = url.searchParams.get("open_only") === "1";
      const extraParams: Record<string, string> = { sort };
      if (openOnly) {
        extraParams.filter = JSON.stringify([
          { field: "payment_status", operator: "not_in", value: ["fully_paid", "paid_offline"] },
        ]);
      }
      const { items, pages, hasMore } = await pennylaneFetchAll("/supplier_invoices", societe, {
        maxPages,
        limit: 100,
        extraParams,
      });

      let suppliers_by_id: Record<string, string> | undefined;
      if (url.searchParams.get("with_suppliers") === "1") {
        await sleep(400);
        const suppliersRes = await pennylaneFetchAll("/suppliers", societe, {
          maxPages: 30,
          limit: 100,
        });
        suppliers_by_id = {};
        for (const raw of suppliersRes.items) {
          if (!raw || typeof raw !== "object") continue;
          const s = raw as Record<string, unknown>;
          const name = typeof s.name === "string" ? s.name.trim() : "";
          if (s.id == null || !name) continue;
          suppliers_by_id[String(s.id)] = name;
        }
      }

      return jsonResponse({
        success: true,
        data: {
          items,
          ...(suppliers_by_id ? { suppliers_by_id } : {}),
          refreshed_at: new Date().toISOString(),
          meta: { pages, has_more: hasMore, sort, open_only: openOnly },
        },
      });
    }

    if (endpoint === "supplier-invoice") {
      const id = (url.searchParams.get("id") || "").trim();
      if (!id) {
        return jsonResponse({ success: false, error: "id facture fournisseur requis" }, 400);
      }
      if (!/^\d+$/.test(id)) {
        return jsonResponse({ success: false, error: "id facture invalide" }, 400);
      }
      const data = await pennylaneGet(`/supplier_invoices/${id}`, societe);
      return jsonResponse({ success: true, data });
    }

    if (endpoint === "bank-summary") {
      const { items, pages } = await pennylaneFetchAll("/bank_accounts", societe, {
        maxPages: 5,
        limit: 100,
      });
      return jsonResponse({
        success: true,
        data: { items, refreshed_at: new Date().toISOString(), meta: { pages } },
      });
    }

    if (endpoint === "bank-transactions") {
      const yearParam = (url.searchParams.get("year") || "").trim();
      const year = /^\d{4}$/.test(yearParam) ? yearParam : String(new Date().getFullYear());
      const dateFrom = (url.searchParams.get("date_from") || `${year}-01-01`).trim();
      const dateTo = (
        url.searchParams.get("date_to") || new Date().toISOString().slice(0, 10)
      ).trim();
      const maxPagesParam = Number.parseInt(url.searchParams.get("max_pages") || "40", 10);
      const maxPages = Number.isFinite(maxPagesParam)
        ? Math.max(1, Math.min(80, maxPagesParam))
        : 40;

      const filters = [
        { field: "date", operator: "gteq", value: dateFrom },
        { field: "date", operator: "lteq", value: dateTo },
      ];
      const { items, pages } = await pennylaneFetchAll("/transactions", societe, {
        maxPages,
        limit: 100,
        extraParams: {
          sort: "-id",
          filter: JSON.stringify(filters),
        },
      });
      return jsonResponse({
        success: true,
        data: {
          items,
          refreshed_at: new Date().toISOString(),
          meta: { pages, date_from: dateFrom, date_to: dateTo },
        },
      });
    }

    return jsonResponse({ success: false, error: `Endpoint inconnu: ${endpoint}` }, 400);
  } catch (err) {
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  } finally {
    requestPennylaneKey = null;
  }
});
