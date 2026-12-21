/**
 * Suggestions d'encaissement pour le mois suivant :
 * affaires commencées dont le CA projeté du mois courant ne couvre pas tout le reste à facturer.
 *
 * Reliquat = reste à facturer − CA déjà projeté ce mois
 * (ex. devis 10 k − 3 k en nov. → 7 k suggérés en déc.).
 *
 * Si le mois cible a ensuite un CA projeté syncé pour l'affaire, ce montant officiel prend le pas.
 */

import type { ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import { buildProjectPilotageRows, type ProjectPilotageRow } from "@/finance/lib/projectedCa";
import { addMonthsIso, monthStartIso } from "@/finance/lib/treso/dates";
import type { CaProjeteParam, TresoReglages } from "@/finance/lib/treso/types";
import {
  affactureCaProjete,
  dateEncaissementCaProjete,
  montantTtcCaProjete,
  paramCaProjete,
} from "@/finance/lib/treso/caProjete";
import type { TypeClient } from "@/finance/lib/treso/types";

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function moisSuivantDe(monthKey: string): string {
  return monthStartIso(addMonthsIso(`${monthKey}-01`, 1)).slice(0, 7);
}

/** Affaire déjà engagée sur le terrain / en production. */
export function affaireCommencee(p: ProjectPilotageRow): boolean {
  if (p.joursConsommes > 0.05) return true;
  if (p.coutMois > 0.5) return true;
  if (p.caRealiseMoisHt > 0.5) return true;
  if (p.caProjeteMoisHt > 0.5) return true;
  if (p.avancementMoPct != null && p.avancementMoPct > 0.5) return true;
  const s = (p.statut || "").toLowerCase();
  return /cours|commenc|production|chantier|en_cours|demarre|démarr/.test(s);
}

/**
 * Reliquat HT attendu au mois suivant = reste à facturer − déjà dans le CA projeté du mois.
 * Ex. devis 10 k, 3 k projetés en nov. → 7 k pour déc.
 *
 * Avec jours chiffrés : on masque la suggestion si le budget MO finit ce mois
 * et que le CA projeté couvre déjà tout le reste.
 */
export function reliquatMoisSuivantHt(p: ProjectPilotageRow): number {
  const reste =
    p.resteAFacturerHt != null
      ? p.resteAFacturerHt
      : Math.max(0, (p.caSigneHt ?? 0) - (p.caFactureHt ?? 0));
  if (!(reste > 0.5)) return 0;

  const apresCaMois = Math.max(0, round2(reste - p.caProjeteMoisHt));
  if (!(apresCaMois > 0.5)) return 0;

  const budget = p.joursBudget;
  if (budget != null && budget > 0) {
    const restants = Math.max(budget - p.joursConsommes, 0);
    const ceMois = Math.min(Math.max(p.joursMoCeMois, 0), restants);
    const apres = Math.max(restants - ceMois, 0);
    if (apres <= 0.05 && p.joursMoMoisSuivant <= 0.05 && p.caProjeteMoisHt >= reste - 0.5) {
      return 0;
    }
  }

  return apresCaMois;
}

export type SuggestionPipelineAffaire = {
  projectId: string;
  /** N° affaire / devis (code). */
  label: string;
  /** Nom client / projet affiché. */
  client: string;
  lieu: string | null;
  statut: string;
  monthKeySource: string;
  monthKeyCible: string;
  caSigneHt: number | null;
  caFactureHt: number | null;
  caProjeteMoisHt: number;
  resteAFacturerHt: number | null;
  /** HT calculé (reliquat ou CA syncé), avant override saisi. */
  montantCalculeHt: number;
  /** HT effectif (override utilisateur si présent). */
  montantHt: number;
  /** true si `pipelineMontantHt` est posé. */
  montantForce: boolean;
  joursBudget: number | null;
  joursConsommes: number;
  joursMoCeMois: number;
  joursMoMoisSuivant: number;
  joursRestantsBudget: number | null;
  factorable: boolean | null;
  /** Décision utilisateur déjà enregistrée. */
  decision: "accepte" | "refuse" | "attente";
  affacture: boolean;
  dateEncaissement: string;
  /** true si le mois cible a déjà un CA projeté syncé pour cette affaire. */
  couvertParCaProjete: boolean;
  montantCaProjeteCibleHt: number | null;
};

/** Titre lisible : nom client / lieu, pas seulement le n° d'affaire. */
export function nomAffairePipeline(p: {
  label: string;
  client: string;
  lieu?: string | null;
}): { titre: string; sousTitre: string } {
  const code = (p.label || "").trim();
  const client = (p.client || "").trim();
  const lieu = (p.lieu || "").trim();
  const nom =
    client && client.toLocaleLowerCase("fr") !== "sans client"
      ? client
      : lieu || code || "Affaire";
  const bits = [code && code !== nom ? code : "", lieu && lieu !== nom ? lieu : ""].filter(
    Boolean,
  );
  return { titre: nom, sousTitre: bits.join(" · ") };
}

function decisionPipeline(
  param: CaProjeteParam | undefined,
  monthKeyCible: string,
): "accepte" | "refuse" | "attente" {
  if (!param || param.pipelineMois !== monthKeyCible) return "attente";
  if (param.pipelineAccepte === false) return "refuse";
  if (param.pipelineAccepte === true) return "accepte";
  return "attente";
}

/**
 * Liste des suggestions pour le mois suivant le snapshot CA projeté courant.
 * `caProjeteCible` = snapshot du mois cible s'il est déjà syncé (sinon null).
 */
export function suggestionsPipelineAffaires(input: {
  snapshot: ProjectedCaSnapshot | null;
  snapshotCible?: ProjectedCaSnapshot | null;
  reglages: TresoReglages;
  societeCode: string;
  classifyClient: (name: string | undefined, r: TresoReglages) => TypeClient;
  delaiForType: (type: TypeClient, r: TresoReglages) => number;
}): SuggestionPipelineAffaire[] {
  const { snapshot, reglages } = input;
  if (!snapshot) return [];
  const monthKeyCible = moisSuivantDe(snapshot.monthKey);
  const projects = buildProjectPilotageRows(snapshot);
  const cibleById = new Map(
    buildProjectPilotageRows(input.snapshotCible ?? null).map((p) => [p.id, p]),
  );

  const out: SuggestionPipelineAffaire[] = [];
  for (const p of projects) {
    if (!affaireCommencee(p)) continue;
    const montantHt = reliquatMoisSuivantHt(p);
    const param = paramCaProjete(reglages, p.id);
    const decision = decisionPipeline(param, monthKeyCible);
    const cible = cibleById.get(p.id);
    const montantCible = cible && cible.caProjeteMoisHt > 0.5 ? cible.caProjeteMoisHt : null;
    // Déjà entièrement dans le CA projeté du mois cible : plus une suggestion, sauf si accepté (suivi).
    if (montantCible != null && montantCible >= (p.resteAFacturerHt ?? montantHt) - 0.5) {
      if (decision === "attente") continue;
    }
    if (!(montantHt > 0.5) && decision === "attente" && montantCible == null) continue;

    const typeClient = input.classifyClient(p.client, reglages);
    const delai = input.delaiForType(typeClient, reglages);
    const joursRestantsBudget =
      p.joursBudget != null ? Math.max(0, round2(p.joursBudget - p.joursConsommes)) : null;

    const calcule = montantCible ?? montantHt;
    const force =
      param?.pipelineMois === monthKeyCible &&
      param.pipelineMontantHt != null &&
      param.pipelineMontantHt >= 0
        ? round2(param.pipelineMontantHt)
        : null;
    out.push({
      projectId: p.id,
      label: p.label,
      client: p.client,
      lieu: p.lieu,
      statut: p.statut,
      monthKeySource: snapshot.monthKey,
      monthKeyCible,
      caSigneHt: p.caSigneHt,
      caFactureHt: p.caFactureHt,
      caProjeteMoisHt: p.caProjeteMoisHt,
      resteAFacturerHt: p.resteAFacturerHt,
      montantCalculeHt: calcule,
      montantHt: force ?? calcule,
      montantForce: force != null,
      joursBudget: p.joursBudget,
      joursConsommes: p.joursConsommes,
      joursMoCeMois: p.joursMoCeMois,
      joursMoMoisSuivant: p.joursMoMoisSuivant,
      joursRestantsBudget,
      factorable: p.factorable,
      decision,
      affacture: affactureCaProjete(p, reglages),
      dateEncaissement: dateEncaissementCaProjete(p.id, monthKeyCible, reglages, delai),
      couvertParCaProjete: montantCible != null,
      montantCaProjeteCibleHt: montantCible,
    });
  }

  return out.sort(
    (a, b) =>
      (a.decision === "attente" ? 0 : 1) - (b.decision === "attente" ? 0 : 1) ||
      b.montantHt - a.montantHt ||
      a.label.localeCompare(b.label, "fr"),
  );
}

export function fluxIdPipelineAffaire(
  societeCode: string,
  projectId: string,
  monthKey: string,
): string {
  return `capipe:${societeCode}:${projectId}@${monthKey}`;
}

export function parseFluxIdPipelineAffaire(
  id: string,
): { societeCode: string; projectId: string; monthKey: string } | null {
  const m = /^capipe:([^:]+):(.+)@(\d{4}-\d{2})$/.exec(id);
  if (!m) return null;
  return { societeCode: m[1]!, projectId: m[2]!, monthKey: m[3]! };
}

/** Affaires acceptées à émettre dans le moteur (hors doublon CA projeté officiel). */
export function pipelineAffairesAEmettre(input: {
  snapshot: ProjectedCaSnapshot | null;
  reglages: TresoReglages;
  todayMonthKey: string;
}): Array<{
  project: ProjectPilotageRow;
  monthKey: string;
  montantHt: number;
  affacture: boolean;
}> {
  const { snapshot, reglages, todayMonthKey } = input;
  if (!snapshot) return [];
  const projects = buildProjectPilotageRows(snapshot);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const out: Array<{
    project: ProjectPilotageRow;
    monthKey: string;
    montantHt: number;
    affacture: boolean;
  }> = [];

  for (const [projectId, param] of Object.entries(reglages.caProjeteParams ?? {})) {
    if (param.pipelineAccepte !== true || !param.pipelineMois) continue;
    const monthKey = param.pipelineMois;
    // Mois déjà couvert par le snapshot officiel courant : les flux `caproj` s'en chargent.
    if (snapshot.monthKey === monthKey) {
      const p = byId.get(projectId);
      if (p && p.caProjeteMoisHt > 0.5) continue;
    }
    const project = byId.get(projectId);
    if (!project) continue;
    let montantHt =
      param.pipelineMontantHt != null && param.pipelineMontantHt >= 0
        ? round2(param.pipelineMontantHt)
        : reliquatMoisSuivantHt(project);
    // Sans override : si on est déjà sur le mois cible sans ligne CA, prendre le reste à facturer.
    if (
      (param.pipelineMontantHt == null || !(param.pipelineMontantHt >= 0)) &&
      snapshot.monthKey === monthKey
    ) {
      montantHt =
        project.resteAFacturerHt != null
          ? project.resteAFacturerHt
          : Math.max(0, (project.caSigneHt ?? 0) - (project.caFactureHt ?? 0));
    }
    if (!(montantHt > 0.5)) continue;
    // Ne pas émettre un mois déjà passé sans override de date.
    if (monthKey < todayMonthKey && !param.dateEncaissement) continue;
    out.push({
      project,
      monthKey,
      montantHt: round2(montantHt),
      affacture: affactureCaProjete(project, reglages),
    });
  }
  return out;
}

export function ttcPipelineAffaire(ht: number, typeClient: TypeClient): number {
  return montantTtcCaProjete(ht, typeClient);
}
