import type { AppelOffre, AoStatut, AoVisiteStatut } from "@/lib/commerceTypes";
import { AO_STATUT_LABELS, AO_VISITE_LABELS } from "@/lib/commerceTypes";
import { daysUntil } from "@/lib/bpuEngine";
import { cleanDisplaySeparators } from "@/lib/displayText";

const JOURS = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];

/** « 2026-12-14 » → Date locale (sans décalage de fuseau). */
function parseDateLocale(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** « Lun. 14/12/2026 » */
export function formatDateLimite(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = parseDateLocale(iso);
  if (!d) return "";
  const jj = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${JOURS[d.getDay()]} ${jj}/${mm}/${d.getFullYear()}`;
}

/** « 12:00:00 » → « 12h00 » */
export function formatHeureLimite(heure: string | null | undefined): string {
  if (!heure) return "";
  const m = /^(\d{1,2}):(\d{2})/.exec(heure);
  if (!m) return "";
  return `${m[1]!.padStart(2, "0")}h${m[2]}`;
}

/** Nom du dossier SharePoint de l'AO, tiré de son URL (« CHEVREUSE_VRD »). */
export function sharepointFolderName(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const idParam = u.searchParams.get("id") ?? u.searchParams.get("RootFolder");
    const path = idParam ?? u.pathname;
    const segments = path.split("/").filter(Boolean);
    let last = segments[segments.length - 1];
    if (last && /\.aspx$/i.test(last)) last = segments[segments.length - 2];
    return last ? decodeURIComponent(last) : null;
  } catch {
    return null;
  }
}

const STATUTS_ACTIFS: AoStatut[] = ["non_traite", "analyse", "en_cours"];

/** Chiffreur à attribuer : vide, ou suivi d'un « ? » (« Demba ? »), sur un AO encore à rendre. */
export function chiffreurAAttribuer(ao: Pick<AppelOffre, "chiffreur" | "statut">): boolean {
  if (!STATUTS_ACTIFS.includes(ao.statut)) return false;
  const c = ao.chiffreur?.trim() ?? "";
  return c === "" || c.includes("?") || /^[àa] attribuer$/i.test(c);
}

export function visiteLabel(statut: AoVisiteStatut | null | undefined): string {
  return statut ? AO_VISITE_LABELS[statut] : "Non vérifié";
}

export const AO_SUIVI_EXPORT_HEADERS = [
  "Date limite de remise",
  "Dossier SharePoint",
  "Statut",
  "Référence",
  "Titre de l'AO",
  "Acheteur / lieu",
  "Lot(s) pour nous",
  "Chiffreur",
  "Visite",
  "Certifs / qualifs exigées",
  "Montant estimé (€ HT)",
] as const;

/** Lignes du récap (une par AO), dans l'ordre de AO_SUIVI_EXPORT_HEADERS. */
export function aoSuiviExportRows(aos: AppelOffre[]): Array<Array<string | number>> {
  return aos.map((ao) => {
    const donneur = ao.donneur_ordre_libre ?? ao.clients?.nom_entreprise ?? "";
    const date = [formatDateLimite(ao.date_limite_depot), formatHeureLimite(ao.heure_limite_depot)]
      .filter(Boolean)
      .join(" ");
    const visite = [ao.visite_statut ? visiteLabel(ao.visite_statut) : "", ao.visite_note ?? ""]
      .filter(Boolean)
      .join(" – ");
    const certifs = `${ao.certifs_alerte ? "⚠ " : ""}${ao.certifs_exigees ?? ""}`.trim();
    return [
      date,
      sharepointFolderName(ao.sharepoint_url) ?? "",
      AO_STATUT_LABELS[ao.statut] ?? ao.statut,
      ao.reference,
      cleanDisplaySeparators(ao.titre),
      [donneur, ao.lieu ? `(${ao.lieu})` : ""].filter(Boolean).join(" "),
      ao.lots_pour_nous ?? "",
      ao.chiffreur ?? "",
      visite || "Non vérifié",
      certifs || "Non vérifié",
      ao.montant_estime ?? "",
    ];
  });
}

/** Télécharge le récap au format Excel. */
export async function exportAoSuiviXlsx(aos: AppelOffre[]): Promise<void> {
  const XLSX = await import("xlsx");
  const sheet = XLSX.utils.aoa_to_sheet([[...AO_SUIVI_EXPORT_HEADERS], ...aoSuiviExportRows(aos)]);
  sheet["!cols"] = [18, 24, 12, 18, 50, 30, 40, 16, 30, 40, 16].map((wch) => ({ wch }));
  sheet["!autofilter"] = { ref: sheet["!ref"] ?? "A1" };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "AO en cours");
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  XLSX.writeFile(book, `Recap_AO_${stamp}.xlsx`);
}

const JOURS_COURTS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/** « J-2 · jeu. 17/12 · 12h00 », avec le ton d'urgence. */
export function aoEcheance(
  ao: Pick<AppelOffre, "date_limite_depot" | "heure_limite_depot" | "statut">,
) {
  if (!ao.date_limite_depot) return { label: "Sans date", countdown: null, tone: "muted" as const };
  const [y, m, d] = ao.date_limite_depot.slice(0, 10).split("-").map(Number);
  const date = new Date(y!, m! - 1, d!);
  const days = daysUntil(ao.date_limite_depot);
  const heure = formatHeureLimite(ao.heure_limite_depot);
  const label = `${JOURS_COURTS[date.getDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}${heure ? ` · ${heure}` : ""}`;
  const termine = ["depose", "gagne", "perdu", "abandonne"].includes(ao.statut);
  let countdown: string | null = null;
  if (days != null && !termine) {
    if (days < 0) countdown = "Dépassée";
    else if (days === 0) countdown = "Aujourd'hui";
    else if (days === 1) countdown = "Demain";
    else countdown = `J-${days}`;
  }
  const tone =
    termine || days == null
      ? ("muted" as const)
      : days < 0
        ? ("muted" as const)
        : days <= 2
          ? ("red" as const)
          : days <= 7
            ? ("orange" as const)
            : ("normal" as const);
  return { label, countdown, tone };
}

export const ECHEANCE_TONE: Record<"muted" | "red" | "orange" | "normal", string> = {
  muted: "bg-muted text-muted-foreground",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  normal: "bg-primary/10 text-primary",
};

const PHONE_RE = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Numéros et e-mails trouvés dans un texte libre (note de visite, certifs…). */
export function extractContacts(text: string | null | undefined) {
  if (!text) return { phones: [] as string[], emails: [] as string[] };
  const phones = [...new Set(text.match(PHONE_RE) ?? [])];
  const emails = [...new Set((text.match(EMAIL_RE) ?? []).map((e) => e.replace(/[.,;]+$/, "")))];
  return { phones, emails };
}
