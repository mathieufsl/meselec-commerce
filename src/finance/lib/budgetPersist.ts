/**
 * Persistance budget en base (journal + lignes P&L).
 * Fire-and-forget : n'interrompt pas la saisie UI.
 */
import { PNL_LINE_DEFINITIONS } from "@/finance/data/pnlTemplate";
import type { PnlForecastOverrides } from "@/finance/lib/dafTypes";
import { supabase as typedSupabase } from "@/integrations/supabase/client";
import { flushDafCloudPersistNow } from "@/finance/lib/dafCloudSnapshots";
import { getDafStoreForCode, setDafStoreForCode } from "@/finance/lib/dafStore";
import { getWriteSocieteCode } from "@/finance/lib/dafWriteTarget";
import { getSocietes } from "@/finance/lib/societes";

const PNL_DEF_BY_ID = new Map(PNL_LINE_DEFINITIONS.map((d) => [d.id, d]));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabase = typedSupabase as any;

type BudgetEventKind =
  | "pnl_forecast"
  | "pnl_custom_line"
  | "pnl_custom_line_delete"
  | "treso_forecast"
  | "treso_forecast_delete";

async function societeIdForCode(code: string): Promise<string | null> {
  const local = getSocietes().find((s) => s.code === code);
  if (local?.id) return local.id;
  const { data } = await supabase.from("daf_societes").select("id").eq("code", code).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

async function currentUserId(): Promise<string | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function appendBudgetEvent(input: {
  kind: BudgetEventKind;
  lineKey: string;
  accountNumber?: string | null | undefined;
  accountLabel?: string | null | undefined;
  monthKey?: string | null | undefined;
  amount?: number | null;
  payload?: Record<string, unknown>;
  societeCode?: string | undefined;
}): Promise<void> {
  try {
    const code = input.societeCode ?? getWriteSocieteCode();
    const societeId = await societeIdForCode(code);
    if (!societeId) return;
    const createdBy = await currentUserId();
    const { error } = await supabase.from("daf_budget_events").insert({
      societe_id: societeId,
      kind: input.kind,
      line_key: input.lineKey,
      account_number: input.accountNumber ?? null,
      account_label: input.accountLabel ?? null,
      month_key: input.monthKey ?? null,
      amount: input.amount ?? null,
      payload: input.payload ?? {},
      created_by: createdBy,
    });
    if (error) console.warn("[budgetPersist] event", error.message);
  } catch (err) {
    console.warn("[budgetPersist] event", err);
  }
}

/** État courant éditable P&L → table dédiée (upsert). */
export async function upsertPnlBudgetLine(input: {
  accountNumber: string;
  accountLabel: string;
  category?: string | null | undefined;
  monthKey: string;
  plannedAmount: number;
  societeCode?: string | undefined;
}): Promise<void> {
  try {
    const code = input.societeCode ?? getWriteSocieteCode();
    const societeId = await societeIdForCode(code);
    if (!societeId) return;
    const { error } = await supabase.from("daf_pnl_budget_lines").upsert(
      {
        societe_id: societeId,
        month_key: input.monthKey,
        account_number: input.accountNumber,
        account_label: input.accountLabel,
        category: input.category ?? null,
        planned_amount: input.plannedAmount,
      },
      { onConflict: "societe_id,month_key,account_number" },
    );
    if (error) console.warn("[budgetPersist] pnl line", error.message);
  } catch (err) {
    console.warn("[budgetPersist] pnl line", err);
  }
}

/** Après une saisie P&L : journal + ligne + flush snapshot cloud. */
export function persistPnlForecastEdit(input: {
  lineId: string;
  accountNumber?: string | null | undefined;
  accountLabel?: string | null | undefined;
  category?: string | null | undefined;
  monthKey: string;
  amount: number;
  skipFlush?: boolean;
}): void {
  const accountNumber = (input.accountNumber || input.lineId).trim();
  const accountLabel = (input.accountLabel || input.lineId).trim();
  void appendBudgetEvent({
    kind: "pnl_forecast",
    lineKey: input.lineId,
    accountNumber,
    accountLabel,
    monthKey: input.monthKey,
    amount: input.amount,
    payload: { category: input.category ?? null },
  });
  void upsertPnlBudgetLine({
    accountNumber,
    accountLabel,
    category: input.category,
    monthKey: input.monthKey,
    plannedAmount: input.amount,
  });
  if (!input.skipFlush) void flushDafCloudPersistNow();
}

/**
 * Complète le Forecast P&L depuis un import Excel sans écraser le travail déjà fait :
 * - n'écrit que les cellules (lineId × mois) absentes des overrides
 * - ne touche pas aux autres mois / lignes
 */
export function mergePnlForecastOverrides(
  incoming: PnlForecastOverrides,
  options?: { societeCode?: string },
): { applied: number; skipped: number } {
  const code = options?.societeCode ?? getWriteSocieteCode();
  const prev = getDafStoreForCode(code);
  const nextOverrides: PnlForecastOverrides = { ...prev.pnlForecastOverrides };
  let applied = 0;
  let skipped = 0;
  const appliedCells: Array<{
    lineId: string;
    monthKey: string;
    amount: number;
  }> = [];

  for (const [lineId, months] of Object.entries(incoming)) {
    if (!months) continue;
    const cur = { ...(nextOverrides[lineId] ?? {}) };
    let touched = false;
    for (const [monthKey, amount] of Object.entries(months)) {
      if (amount == null || !Number.isFinite(amount)) continue;
      if (cur[monthKey] != null) {
        skipped += 1;
        continue;
      }
      cur[monthKey] = amount;
      touched = true;
      applied += 1;
      appliedCells.push({ lineId, monthKey, amount });
    }
    if (touched) nextOverrides[lineId] = cur;
  }

  if (applied === 0) return { applied, skipped };

  setDafStoreForCode(code, (s) => ({
    ...s,
    pnlForecastOverrides: nextOverrides,
  }));

  for (const cell of appliedCells) {
    const def = PNL_DEF_BY_ID.get(cell.lineId);
    persistPnlForecastEdit({
      lineId: cell.lineId,
      accountNumber: def?.accountNumber ?? null,
      accountLabel: def?.label?.replace(/^\s*↳\s*/, "").trim() ?? cell.lineId,
      category: def?.category ?? null,
      monthKey: cell.monthKey,
      amount: cell.amount,
      skipFlush: true,
    });
  }
  void flushDafCloudPersistNow();

  return { applied, skipped };
}

/** Création / suppression d'une ligne P&L hors mapping. */
export function persistPnlCustomLineEdit(input: {
  lineId: string;
  label: string;
  section: "produits" | "charges";
  accountNumber?: string | null | undefined;
  category?: string | null | undefined;
  deleted?: boolean;
  societeCode?: string | undefined;
}): void {
  void appendBudgetEvent({
    kind: input.deleted ? "pnl_custom_line_delete" : "pnl_custom_line",
    lineKey: input.lineId,
    accountNumber: input.accountNumber ?? null,
    accountLabel: input.label,
    societeCode: input.societeCode,
    payload: {
      section: input.section,
      category: input.category ?? null,
    },
  });
  void flushDafCloudPersistNow();
}

/** Après une saisie / suppression budget Tréso Forecast. */
export function persistTresoForecastEdit(input: {
  id: string;
  compte?: string | null;
  libelle?: string | null;
  monthKey?: string | null | undefined;
  amount?: number | null;
  deleted?: boolean;
  societeCode: string;
  payload?: Record<string, unknown>;
}): void {
  void appendBudgetEvent({
    kind: input.deleted ? "treso_forecast_delete" : "treso_forecast",
    lineKey: input.id,
    accountNumber: input.compte,
    accountLabel: input.libelle,
    monthKey: input.monthKey,
    amount: input.amount ?? null,
    societeCode: input.societeCode,
    payload: input.payload ?? {},
  });
}
