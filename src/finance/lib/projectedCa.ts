import type { ProjectedCaRow, ProjectedCaSnapshot } from "@/finance/lib/dafTypes";

function finiteOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function stringOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Lit le flag factorisable Suivi (plusieurs noms possibles selon version bridge). */
function boolOrNull(value: unknown): boolean | null {
  if (value === true || value === false) return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return null;
}

function mapFactorable(row: Record<string, unknown>): boolean | null {
  for (const key of [
    "factorable",
    "affacturable",
    "isFactorable",
    "is_factorable",
    "factorisable",
  ]) {
    const v = boolOrNull(row[key]);
    if (v != null) return v;
  }
  return null;
}

function mapRow(value: unknown): ProjectedCaRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const rowType = row["rowType"];
  if (rowType !== "cout" && rowType !== "projete" && rowType !== "realise") {
    return null;
  }
  const id = stringOrEmpty(row["id"]);
  const projectId = stringOrEmpty(row["projectId"]);
  if (!id || !projectId) return null;

  return {
    id,
    projectId,
    projectLabel: stringOrEmpty(row["projectLabel"]),
    client: stringOrEmpty(row["client"]),
    lieu: typeof row["lieu"] === "string" ? row["lieu"] : null,
    secteur: typeof row["secteur"] === "string" ? row["secteur"] : null,
    statutProjet: stringOrEmpty(row["statutProjet"]),
    rowType,
    avancementMoPct: finiteOrNull(row["avancementMoPct"]),
    avancementCoutPct: finiteOrNull(row["avancementCoutPct"]),
    coutCible: finiteOrNull(row["coutCible"]),
    montantDevis: finiteOrNull(row["montantDevis"]),
    montantFacture: finiteOrNull(row["montantFacture"]),
    total: finiteOrNull(row["total"]) ?? 0,
    factorable: mapFactorable(row),
    joursBudget: finiteOrNull(row["joursBudget"] ?? row["jours_budget"] ?? row["heures_estimees"]),
    joursConsommes: finiteOrNull(row["joursConsommes"] ?? row["jours_consommes"]),
    joursMoCeMois: finiteOrNull(row["joursMoCeMois"] ?? row["jours_mo_ce_mois"]),
    joursMoMoisSuivant: finiteOrNull(row["joursMoMoisSuivant"] ?? row["jours_mo_mois_suivant"]),
  };
}

function monthKeyOf(snapshot: Record<string, unknown>): string {
  return stringOrEmpty(snapshot["month_key"]) || stringOrEmpty(snapshot["monthKey"]);
}

/**
 * Brouillon Suivi prioritaire s'il est non vide (ex. Actualiser après validation),
 * sinon lignes officielles. Aligné sur l’UI Suivi qui affiche le brouillon quand présent.
 */
function rowsOf(snapshot: Record<string, unknown>): unknown[] {
  if (Array.isArray(snapshot["draft_rows"]) && snapshot["draft_rows"].length > 0) {
    return snapshot["draft_rows"];
  }
  if (Array.isArray(snapshot["draftRows"]) && snapshot["draftRows"].length > 0) {
    return snapshot["draftRows"];
  }
  if (Array.isArray(snapshot["rows"])) return snapshot["rows"];
  return [];
}

function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Mappe la réponse bridge `ca-projete` (liste de snapshots mensuels).
 * Préfère le mois calendaire courant avec des lignes, sinon le plus récent non vide.
 */
export function mapProjectedCaSnapshot(payload: unknown): ProjectedCaSnapshot | null {
  const list: unknown[] = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? [payload]
      : [];
  if (!list.length) return null;

  const parsed = list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((raw) => ({
      raw,
      monthKey: monthKeyOf(raw),
      rawRows: rowsOf(raw),
    }))
    .filter((item) => item.monthKey);

  if (!parsed.length) return null;

  const current = currentMonthKey();
  const withRows = parsed.filter((item) => item.rawRows.length > 0);
  const chosen =
    withRows.find((item) => item.monthKey === current) ??
    withRows[0] ??
    parsed.find((item) => item.monthKey === current) ??
    parsed[0];
  if (!chosen) return null;

  const rows = chosen.rawRows.map(mapRow).filter((row): row is ProjectedCaRow => row != null);
  const refreshed = chosen.raw["refreshed_at"] ?? chosen.raw["refreshedAt"] ?? null;
  return {
    monthKey: chosen.monthKey,
    refreshedAt: typeof refreshed === "string" ? refreshed : null,
    rows,
  };
}

export type ProjectPilotageRow = {
  id: string;
  label: string;
  client: string;
  lieu: string | null;
  secteur: string | null;
  statut: string;
  caSigneHt: number | null;
  caFactureHt: number | null;
  resteAFacturerHt: number | null;
  caProjeteMoisHt: number;
  caRealiseMoisHt: number;
  coutMois: number;
  coutCibleHt: number | null;
  margeCibleHt: number | null;
  avancementMoPct: number | null;
  /** true si Suivi marque l'affaire factorisable ; null si non renseigné. */
  factorable: boolean | null;
  joursBudget: number | null;
  joursConsommes: number;
  joursMoCeMois: number;
  joursMoMoisSuivant: number;
};

export function buildProjectPilotageRows(
  snapshot: ProjectedCaSnapshot | null,
): ProjectPilotageRow[] {
  if (!snapshot) return [];
  const grouped = new Map<string, ProjectPilotageRow>();

  for (const row of snapshot.rows) {
    let project = grouped.get(row.projectId);
    if (!project) {
      const caSigne = row.montantDevis;
      const coutCible = row.coutCible;
      project = {
        id: row.projectId,
        label: row.projectLabel || row.client || row.projectId,
        client: row.client,
        lieu: row.lieu,
        secteur: row.secteur,
        statut: row.statutProjet,
        caSigneHt: caSigne,
        caFactureHt: row.montantFacture,
        resteAFacturerHt:
          caSigne != null && row.montantFacture != null
            ? Math.max(0, caSigne - row.montantFacture)
            : null,
        caProjeteMoisHt: 0,
        caRealiseMoisHt: 0,
        coutMois: 0,
        coutCibleHt: coutCible,
        margeCibleHt: caSigne != null && coutCible != null ? caSigne - coutCible : null,
        avancementMoPct: row.avancementMoPct,
        factorable: row.factorable ?? null,
        joursBudget: row.joursBudget ?? null,
        joursConsommes: row.joursConsommes ?? 0,
        joursMoCeMois: row.joursMoCeMois ?? 0,
        joursMoMoisSuivant: row.joursMoMoisSuivant ?? 0,
      };
      grouped.set(row.projectId, project);
    } else {
      if (project.factorable == null && row.factorable != null) project.factorable = row.factorable;
      if (project.joursBudget == null && row.joursBudget != null)
        project.joursBudget = row.joursBudget;
      if ((row.joursConsommes ?? 0) > project.joursConsommes) {
        project.joursConsommes = row.joursConsommes ?? 0;
      }
      if ((row.joursMoCeMois ?? 0) > project.joursMoCeMois) {
        project.joursMoCeMois = row.joursMoCeMois ?? 0;
      }
      if ((row.joursMoMoisSuivant ?? 0) > project.joursMoMoisSuivant) {
        project.joursMoMoisSuivant = row.joursMoMoisSuivant ?? 0;
      }
    }
    if (row.rowType === "projete") project.caProjeteMoisHt += row.total;
    if (row.rowType === "realise") project.caRealiseMoisHt += row.total;
    if (row.rowType === "cout") project.coutMois += row.total;
  }

  return [...grouped.values()].sort((a, b) => b.caProjeteMoisHt - a.caProjeteMoisHt);
}
