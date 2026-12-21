import type { PayrollLine } from "@/finance/lib/dafTypes";

/**
 * Réponse de l'endpoint masse-salariale (daf-bridge Suivi).
 *
 * `salaire_net` = net théorique de base (colonne « Net théorique » RH).
 * `mois[].net` = net à verser du mois (colonne « Net » RH) : saisie manuelle, sinon
 * (salaire_net ÷ jours ouvrés) × jours travaillés ; sans présence → repli théorique.
 * Ne pas confondre avec « Prév. » RH (coût CG chargé THM×heures), hors périmètre cash net.
 */
export type SuiviMasseSalariale = {
  employes?: Array<{
    employe_id: string;
    nom: string;
    prenom: string;
    poste: string | null;
    secteur: string | null;
    actif: boolean;
    salaire_net: number | null;
    mois: Array<{
      mois: string;
      net: number | null;
      charge: number | null;
      net_manuel: boolean;
      charge_manuel: boolean;
      jours_ouvres?: number;
      jours_travailles?: number;
    }>;
  }>;
  months?: string[];
  coef_charge?: number;
  refreshed_at?: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function mapSuiviPayrollLines(
  payload: SuiviMasseSalariale | null | undefined,
): PayrollLine[] {
  const months = payload?.months ?? [];
  return (payload?.employes ?? []).map((e) => {
    // Mois de la fenêtre absents de la réponse = rien à payer (pas de repli sur le net de base).
    const monthly: Record<string, number> = Object.fromEntries(months.map((mk) => [mk, 0]));
    const chargesMonthly: Record<string, number> = Object.fromEntries(months.map((mk) => [mk, 0]));
    for (const m of e.mois) {
      const net = m.net ?? 0;
      monthly[m.mois] = round2(net);
      chargesMonthly[m.mois] = round2(Math.max(0, (m.charge ?? 0) - net));
    }
    return {
      id: `suivi:${e.employe_id}`,
      fullName: `${e.prenom} ${e.nom}`.trim(),
      category: e.poste ?? "",
      sector: e.secteur ?? "",
      status: e.actif ? "Actif" : "Archivé (Suivi)",
      netMonthly: e.salaire_net ?? 0,
      monthly,
      chargesMonthly,
      source: "suivi",
      active: true,
    };
  });
}

/**
 * Remplace les lignes Suivi tout en conservant les saisies manuelles (`source !== "suivi"`).
 * Les manuelles restent en tête pour rester visibles après sync.
 */
export function mergeSuiviPayrollLines(
  existing: PayrollLine[] | undefined,
  suivi: PayrollLine[],
): PayrollLine[] {
  const manual = (existing ?? []).filter((line) => line.source !== "suivi");
  return [...manual, ...suivi];
}
