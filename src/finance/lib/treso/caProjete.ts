/**
 * Pont CA projeté ERP (MESELEC Suivi) → Gestion tréso.
 *
 * Pipeline déjà en place :
 *   Suivi `finance_ca_projete_snapshots`
 *     → daf-bridge `ca-projete`
 *     → sync `projectedCaSnapshot` (+ cache `erp_cache_ca_projete`)
 *     → page Chantiers / brief
 *
 * Ici : résumés + alimentation de la projection d'activité (CA mensuel HT)
 * + paramètres chantier (date d'encaissement / factor) → flux `caproj:…`.
 */

import type { ClientInvoice, ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import { buildProjectPilotageRows, type ProjectPilotageRow } from "@/finance/lib/projectedCa";
import { addDaysIso, isValidIso, monthEndIso } from "@/finance/lib/treso/dates";
import type { CaProjeteParam, TresoReglages, TypeClient } from "@/finance/lib/treso/types";

export type ResumeCaProjete = {
  monthKey: string;
  refreshedAt: string | null;
  nbProjets: number;
  /** CA projeté du mois (HT, somme des lignes `projete`). */
  caProjeteMoisHt: number;
  caRealiseMoisHt: number;
  resteAFacturerHt: number;
  caSigneHt: number;
  /** Estimation TTC pour lecture cash (TVA standard). */
  caProjeteMoisTtc: number;
};

export function resumeCaProjete(
  snapshot: ProjectedCaSnapshot | null,
  tvaRate = 0.2,
): ResumeCaProjete | null {
  if (!snapshot) return null;
  const projects = buildProjectPilotageRows(snapshot);
  if (!projects.length) return null;
  const caProjeteMoisHt = round2(projects.reduce((s, p) => s + p.caProjeteMoisHt, 0));
  const caRealiseMoisHt = round2(projects.reduce((s, p) => s + p.caRealiseMoisHt, 0));
  const resteAFacturerHt = round2(
    projects.reduce((s, p) => s + (p.resteAFacturerHt ?? 0), 0),
  );
  const caSigneHt = round2(projects.reduce((s, p) => s + (p.caSigneHt ?? 0), 0));
  return {
    monthKey: snapshot.monthKey,
    refreshedAt: snapshot.refreshedAt,
    nbProjets: projects.length,
    caProjeteMoisHt,
    caRealiseMoisHt,
    resteAFacturerHt,
    caSigneHt,
    caProjeteMoisTtc: round2(caProjeteMoisHt * (1 + tvaRate)),
  };
}

/** CA mensuel HT à injecter dans `projectionCaMensuelHt` (null si indisponible). */
export function caProjetePourProjection(snapshot: ProjectedCaSnapshot | null): number | null {
  const r = resumeCaProjete(snapshot);
  if (!r || r.caProjeteMoisHt <= 0.5) return null;
  return r.caProjeteMoisHt;
}

/**
 * Écart production projetée vs factures clients émises sur le même mois.
 * Sert de contrôle de cohérence (pas encore de flux auto).
 */
export function ecartCaProjeteVsFacture(
  snapshot: ProjectedCaSnapshot | null,
  invoices: ClientInvoice[],
): {
  monthKey: string;
  caProjeteMoisHt: number;
  caFactureMoisHt: number;
  ecartHt: number;
} | null {
  const r = resumeCaProjete(snapshot);
  if (!r) return null;
  const caFactureMoisHt = round2(
    invoices
      .filter((inv) => (inv.date || "").startsWith(r.monthKey))
      .reduce((s, inv) => s + (inv.amountHt ?? (inv.amountTtc ?? 0) / 1.2), 0),
  );
  return {
    monthKey: r.monthKey,
    caProjeteMoisHt: r.caProjeteMoisHt,
    caFactureMoisHt,
    ecartHt: round2(r.caProjeteMoisHt - caFactureMoisHt),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function normToken(s: string): string {
  return s
    .toLocaleUpperCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/g, "");
}

/** Codes affaire type 103AXI045 extraits de l'id / libellé Suivi. */
export function codesAffaireProjet(
  project: Pick<ProjectPilotageRow, "id" | "label">,
): string[] {
  const raw = `${project.id} ${project.label}`.toUpperCase();
  const found = raw.match(/\b\d{2,3}[A-Z]{2,4}\d{2,3}\b/g) ?? [];
  const out = new Set<string>();
  const idNorm = normToken(project.id);
  if (idNorm.length >= 5) out.add(idNorm);
  for (const c of found) {
    const n = normToken(c);
    if (n.length >= 5) out.add(n);
  }
  return [...out];
}

function factureAnnulee(inv: ClientInvoice): boolean {
  const s = (inv.status || inv.statusLabel || "").toLowerCase();
  return s === "cancelled" || s === "canceled" || s === "annule" || s === "annulée";
}

function htFacture(inv: ClientInvoice): number {
  if (inv.amountHt != null && inv.amountHt > 0) return inv.amountHt;
  if (inv.amountTtc != null && inv.amountTtc > 0) return inv.amountTtc / 1.2;
  return 0;
}

function blobFacture(inv: ClientInvoice): string {
  return normToken(
    [inv.chantierCode, inv.chantier, inv.label, inv.number, inv.client].filter(Boolean).join(" "),
  );
}

function clientProche(a: string, b: string): boolean {
  const na = normToken(a);
  const nb = normToken(b);
  if (na.length < 4 || nb.length < 4) return false;
  return na.includes(nb) || nb.includes(na);
}

export type CouvertureCaProjete = {
  /** HT encore à projeter après factures / réalisé Suivi. */
  caRestantHt: Map<string, number>;
  /**
   * HT facture encore disponible par projet après avoir mangé le CA projeté
   * (sert à réduire les « Fin d'affaire »).
   */
  factureHtRestant: Map<string, number>;
};

/**
 * CA projeté encore à encaisser (HT) après factures Pennylane du même chantier / client.
 * Évite le double comptage (ex. AXIMUM facturé + avance reçue, mais `caproj:103AXI045` encore là).
 *
 * Ordre : réalisé Suivi → match n° affaire → match client **sur le mois du snapshot seulement**.
 * (Un match client sur tout l'historique vidait tout décembre.)
 */
export function couvrirCaProjeteParFactures(
  projects: ProjectPilotageRow[],
  invoices: ClientInvoice[],
  monthKey?: string,
): CouvertureCaProjete {
  const caRestantHt = new Map<string, number>();
  const factureHtRestant = new Map<string, number>();
  for (const p of projects) {
    caRestantHt.set(p.id, Math.max(0, round2(p.caProjeteMoisHt - (p.caRealiseMoisHt || 0))));
    factureHtRestant.set(p.id, 0);
  }

  const mois = monthKey && /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : null;

  const dispo: Array<{ inv: ClientInvoice; ht: number; blob: string; moisInv: string }> = [];
  for (const inv of invoices) {
    if (factureAnnulee(inv)) continue;
    const ht = htFacture(inv);
    if (!(ht > 0.5)) continue;
    const d = (inv.date || "").slice(0, 10);
    const moisInv = d.slice(0, 7);
    // Uniquement le mois du snapshot : une facture de nov. ne doit pas vider le CA de déc.
    if (mois && moisInv !== mois) continue;
    dispo.push({ inv, ht, blob: blobFacture(inv), moisInv });
  }

  const allouer = (p: ProjectPilotageRow, fort: boolean) => {
    let resteCa = caRestantHt.get(p.id) ?? 0;
    let surplusFacture = factureHtRestant.get(p.id) ?? 0;
    const codes = fort ? codesAffaireProjet(p) : [];
    if (fort && !codes.length) return;
    for (const row of dispo) {
      if (!(row.ht > 0.5)) continue;
      if (fort) {
        if (!codes.some((c) => row.blob.includes(c))) continue;
      } else {
        if (!p.client.trim() || !clientProche(p.client, row.inv.client || "")) continue;
      }
      // D'abord le CA projeté ; le trop-plein du mois sert à la Fin d'affaire.
      if (resteCa > 0.5) {
        const prisCa = Math.min(row.ht, resteCa);
        row.ht = round2(row.ht - prisCa);
        resteCa = round2(resteCa - prisCa);
      }
      if (row.ht > 0.5) {
        surplusFacture = round2(surplusFacture + row.ht);
        row.ht = 0;
      }
    }
    caRestantHt.set(p.id, Math.max(0, resteCa));
    factureHtRestant.set(p.id, Math.max(0, surplusFacture));
  };

  for (const p of projects) allouer(p, true);
  const parClient = [...projects].sort(
    (a, b) => (caRestantHt.get(b.id) ?? 0) - (caRestantHt.get(a.id) ?? 0),
  );
  for (const p of parClient) allouer(p, false);

  return { caRestantHt, factureHtRestant };
}

export function caProjeteRestantParProjet(
  projects: ProjectPilotageRow[],
  invoices: ClientInvoice[],
  monthKey?: string,
): Map<string, number> {
  return couvrirCaProjeteParFactures(projects, invoices, monthKey).caRestantHt;
}

/** Id stable du flux trésorerie pour une affaire CA projeté. */
export function fluxIdCaProjete(societeCode: string, projectId: string, monthKey: string): string {
  return `caproj:${societeCode}:${projectId}@${monthKey}`;
}

export function parseFluxIdCaProjete(
  id: string,
): { societeCode: string; projectId: string; monthKey: string } | null {
  const m = /^caproj:([^:]+):(.+)@(\d{4}-\d{2})$/.exec(id);
  if (!m) return null;
  return { societeCode: m[1]!, projectId: m[2]!, monthKey: m[3]! };
}

export function paramCaProjete(
  reglages: TresoReglages,
  projectId: string,
): CaProjeteParam | undefined {
  return reglages.caProjeteParams?.[projectId];
}

function clientAffactureSiDeclare(
  name: string,
  reglages: TresoReglages,
): boolean | null {
  const n = name.trim();
  if (!n) return null;
  const direct = reglages.clientsAffactures[n];
  if (direct != null) return direct;
  const norm = n
    .toLocaleUpperCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .trim();
  for (const [k, v] of Object.entries(reglages.clientsAffactures)) {
    const kn = k
      .toLocaleUpperCase("fr")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z0-9 ]+/g, " ")
      .trim();
    if (kn === norm) return v;
  }
  return null;
}

/**
 * Factor pour une affaire : override chantier → client déclaré → flag ERP Suivi.
 */
export function affactureCaProjete(
  project: Pick<ProjectPilotageRow, "id" | "client" | "factorable">,
  reglages: TresoReglages,
  _clientAffacture?: (name: string | undefined, r: TresoReglages) => boolean,
): boolean {
  const param = paramCaProjete(reglages, project.id);
  if (param?.affacture != null) return param.affacture;
  const declare = clientAffactureSiDeclare(project.client, reglages);
  if (declare != null) return declare;
  return project.factorable === true;
}

/** Date d'encaissement : override chantier, sinon fin de mois + délai (jours). */
export function dateEncaissementCaProjete(
  projectId: string,
  monthKey: string,
  reglages: TresoReglages,
  delaiJours: number,
): string {
  const forced = paramCaProjete(reglages, projectId)?.dateEncaissement;
  if (forced && isValidIso(forced)) return forced;
  return addDaysIso(monthEndIso(`${monthKey}-01`), delaiJours);
}

export function montantTtcCaProjete(ht: number, typeClient: TypeClient): number {
  const taux = typeClient === "sous_traitance" ? 0 : 0.2;
  return round2(ht * (1 + taux));
}

function delaiType(type: TypeClient, r: TresoReglages): number {
  if (type === "public") return r.delaiPublicJours;
  if (type === "sous_traitance") return r.delaiSousTraitanceJours;
  return r.delaiPriveJours;
}

export type CaProjetePanelData = {
  societeCode: string;
  projectId: string;
  monthKey: string;
  label: string;
  client: string;
  statut: string;
  secteur: string | null;
  caProjeteMoisHt: number;
  caRealiseMoisHt: number;
  resteAFacturerHt: number | null;
  affacture: boolean;
  affactureOverride: boolean;
  dateEncaissement: string;
  dateCalculee: string;
  erpFactorable: boolean | null;
};

export function resolveCaProjetePanel(
  societeCode: string,
  projectId: string,
  snapshot: ProjectedCaSnapshot | null,
  reglages: TresoReglages,
  classifyClientFn: (name: string | undefined, r: TresoReglages) => TypeClient,
): CaProjetePanelData | null {
  if (!snapshot) return null;
  const project = buildProjectPilotageRows(snapshot).find((p) => p.id === projectId);
  if (!project) return null;
  const typeClient = classifyClientFn(project.client, reglages);
  const delai = delaiType(typeClient, reglages);
  const dateCalculee = addDaysIso(monthEndIso(`${snapshot.monthKey}-01`), delai);
  const param = paramCaProjete(reglages, projectId);
  return {
    societeCode,
    projectId,
    monthKey: snapshot.monthKey,
    label: project.label,
    client: project.client,
    statut: project.statut,
    secteur: project.secteur,
    caProjeteMoisHt: project.caProjeteMoisHt,
    caRealiseMoisHt: project.caRealiseMoisHt,
    resteAFacturerHt: project.resteAFacturerHt,
    affacture: affactureCaProjete(project, reglages),
    affactureOverride: param?.affacture != null,
    dateEncaissement: dateEncaissementCaProjete(projectId, snapshot.monthKey, reglages, delai),
    dateCalculee,
    erpFactorable: project.factorable,
  };
}
