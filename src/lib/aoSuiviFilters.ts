import {
  chiffreurAAttribuer,
  formatDateLimite,
  sharepointFolderName,
  visiteLabel,
} from "@/lib/aoSuivi";
import { formatEuro } from "@/lib/bpuEngine";
import { AO_STATUT_LABELS, AO_STATUTS, type AppelOffre } from "@/lib/commerceTypes";
import { cleanDisplaySeparators } from "@/lib/displayText";

/** Filtres et tris par colonne du tableau de suivi, comme les flèches d'un tableur. */

export type AoSuiviColKey =
  | "date"
  | "dossier"
  | "statut"
  | "titre"
  | "acheteur"
  | "lots"
  | "chiffreur"
  | "visite"
  | "certifs"
  | "montant";

export type AoSuiviSort = { key: AoSuiviColKey; dir: "asc" | "desc" } | null;

/** Valeurs retenues par colonne ; colonne absente = pas de filtre. */
export type AoSuiviColumnFilters = Partial<Record<AoSuiviColKey, string[]>>;

export const VIDE = "(Vide)";

/** Libellé d'une cellule tel qu'il apparaît dans la liste de filtre. */
export function aoSuiviValue(ao: AppelOffre, key: AoSuiviColKey): string {
  switch (key) {
    case "date":
      return formatDateLimite(ao.date_limite_depot) || "(Sans date)";
    case "dossier":
      return ao.sharepoint_url
        ? (sharepointFolderName(ao.sharepoint_url) ?? "Dossier")
        : "(Aucun dossier)";
    case "statut":
      return AO_STATUT_LABELS[ao.statut] ?? ao.statut;
    case "titre":
      return cleanDisplaySeparators(ao.titre) || VIDE;
    case "acheteur":
      return (ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "").trim() || VIDE;
    case "lots":
      return ao.lots_pour_nous?.trim() || VIDE;
    case "chiffreur":
      if (chiffreurAAttribuer(ao) && !ao.chiffreur?.trim()) return "(À attribuer)";
      return ao.chiffreur?.trim() || VIDE;
    case "visite":
      return visiteLabel(ao.visite_statut);
    case "certifs":
      if (ao.certifs_alerte) return "⚠ Certif manquante";
      return ao.certifs_exigees?.trim() || "(Non vérifié)";
    case "montant":
      return ao.montant_estime != null ? formatEuro(ao.montant_estime, 0) : VIDE;
  }
}

/** Valeur de tri : nombre ou texte ; null = toujours en bas. */
function sortValue(ao: AppelOffre, key: AoSuiviColKey): number | string | null {
  switch (key) {
    case "date":
      return ao.date_limite_depot
        ? `${ao.date_limite_depot.slice(0, 10)} ${ao.heure_limite_depot ?? "99"}`
        : null;
    case "montant":
      return ao.montant_estime;
    case "statut":
      return AO_STATUTS.indexOf(ao.statut);
    default: {
      const v = aoSuiviValue(ao, key);
      return v.startsWith("(") ? null : v.toLocaleLowerCase("fr");
    }
  }
}

function matches(ao: AppelOffre, filters: AoSuiviColumnFilters, except?: AoSuiviColKey) {
  for (const [key, values] of Object.entries(filters) as Array<[AoSuiviColKey, string[]]>) {
    if (key === except || !values) continue;
    if (!values.includes(aoSuiviValue(ao, key))) return false;
  }
  return true;
}

export function applyAoSuiviView(
  aos: AppelOffre[],
  filters: AoSuiviColumnFilters,
  sort: AoSuiviSort,
): AppelOffre[] {
  const rows = aos.filter((ao) => matches(ao, filters));
  if (!sort) return rows;
  const factor = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
    return String(va).localeCompare(String(vb), "fr", { numeric: true }) * factor;
  });
}

/**
 * Valeurs proposées dans le filtre d'une colonne, avec leur nombre de lignes,
 * compte tenu des filtres des autres colonnes (comme Excel).
 */
export function aoSuiviOptions(
  aos: AppelOffre[],
  filters: AoSuiviColumnFilters,
  key: AoSuiviColKey,
): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  const order = new Map<string, number | string | null>();
  for (const ao of aos) {
    if (!matches(ao, filters, key)) continue;
    const v = aoSuiviValue(ao, key);
    counts.set(v, (counts.get(v) ?? 0) + 1);
    if (!order.has(v)) order.set(v, sortValue(ao, key));
  }
  // Une valeur cochée qui n'existe plus doit rester décochable.
  for (const v of filters[key] ?? []) if (!counts.has(v)) counts.set(v, 0);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => {
      const oa = order.get(a.value) ?? null;
      const ob = order.get(b.value) ?? null;
      if (oa == null && ob == null) return a.value.localeCompare(b.value, "fr");
      if (oa == null) return 1;
      if (ob == null) return -1;
      if (typeof oa === "number" && typeof ob === "number") return oa - ob;
      return String(oa).localeCompare(String(ob), "fr", { numeric: true });
    });
}

const CLOS = new Set(["gagne", "perdu", "abandonne", "supprime"]);

/**
 * Ordre par défaut (aucun tri de colonne) : d'abord les AO ouverts à rendre,
 * de la date la plus proche à la plus lointaine ; puis ceux sans date ; enfin
 * les dates passées et les dossiers clos, du plus récent au plus ancien.
 */
export function aoOrdreParDefaut(aos: AppelOffre[], today = new Date()): AppelOffre[] {
  const jour = today.toISOString().slice(0, 10);
  const rang = (ao: AppelOffre) => {
    const d = ao.date_limite_depot?.slice(0, 10);
    if (CLOS.has(ao.statut)) return 3;
    if (!d) return 1;
    return d >= jour ? 0 : 2;
  };
  return [...aos].sort((a, b) => {
    const ra = rang(a);
    const rb = rang(b);
    if (ra !== rb) return ra - rb;
    const da = a.date_limite_depot ?? "";
    const db = b.date_limite_depot ?? "";
    return ra === 0 ? da.localeCompare(db) : db.localeCompare(da);
  });
}
