import { fmtMois, monthEndIso, monthStartIso } from "./dates";
import type { TresoTimeline } from "./engine";
import type { FluxCategorie, TresoFlux } from "./types";

export type ResumeCategorie = {
  categorie: FluxCategorie;
  sens: "entree" | "sortie";
  montant: number;
  flux: TresoFlux[];
};

export type ResumeMois = {
  monthKey: string;
  label: string;
  debut: string;
  fin: string;
  entrees: number;
  sorties: number;
  net: number;
  nbFlux: number;
};

export type ResumePeriode = {
  debut: string;
  fin: string;
  entrees: number;
  sorties: number;
  net: number;
  /** Solde en fin de dernier jour ; null hors horizon ou avant le relevé. */
  soldeFin: number | null;
  /** Trié par montant décroissant. */
  categories: ResumeCategorie[];
  /** Un mois par ligne, chronologique (pour contrôle). */
  mois: ResumeMois[];
  flux: TresoFlux[];
};

/** Bornes (min / max des dates) d'une liste de flux. */
export function periodeDe(list: TresoFlux[]): { debut: string; fin: string } | null {
  if (!list.length) return null;
  let debut = list[0]!.date;
  let fin = debut;
  for (const f of list) {
    if (f.date < debut) debut = f.date;
    if (f.date > fin) fin = f.date;
  }
  return { debut, fin };
}

/** Découpe encaissements / décaissements mois par mois entre deux bornes. */
export function resumeParMois(flux: TresoFlux[], debut: string, fin: string): ResumeMois[] {
  const byMonth = new Map<string, ResumeMois>();
  for (const f of flux) {
    if (f.date < debut || f.date > fin || !f.montant) continue;
    const monthKey = f.date.slice(0, 7);
    let row = byMonth.get(monthKey);
    if (!row) {
      const start = monthStartIso(`${monthKey}-01`);
      const end = monthEndIso(start);
      row = {
        monthKey,
        label: fmtMois(start),
        debut: start < debut ? debut : start,
        fin: end > fin ? fin : end,
        entrees: 0,
        sorties: 0,
        net: 0,
        nbFlux: 0,
      };
      byMonth.set(monthKey, row);
    }
    if (f.sens === "entree") row.entrees += f.montant;
    else row.sorties += f.montant;
    row.nbFlux += 1;
  }
  return [...byMonth.values()]
    .map((r) => ({ ...r, net: r.entrees - r.sorties }))
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

/** Encaissements / décaissements de toutes catégories entre debut et fin inclus. */
export function resumePeriode(
  flux: TresoFlux[],
  timeline: TresoTimeline,
  debut: string,
  fin: string,
): ResumePeriode {
  const byKey = new Map<string, ResumeCategorie>();
  const inPeriode: TresoFlux[] = [];
  let entrees = 0;
  let sorties = 0;
  for (const f of flux) {
    if (f.date < debut || f.date > fin || !f.montant) continue;
    inPeriode.push(f);
    if (f.sens === "entree") entrees += f.montant;
    else sorties += f.montant;
    const key = `${f.sens}|${f.categorie}`;
    let c = byKey.get(key);
    if (!c) {
      c = { categorie: f.categorie, sens: f.sens, montant: 0, flux: [] };
      byKey.set(key, c);
    }
    c.montant += f.montant;
    c.flux.push(f);
  }
  const idx = timeline.indexByDate.get(fin);
  const soldeFin =
    idx != null && idx >= timeline.debutIdx ? (timeline.days[idx]?.solde ?? null) : null;
  return {
    debut,
    fin,
    entrees,
    sorties,
    net: entrees - sorties,
    soldeFin,
    categories: [...byKey.values()].sort((a, b) => b.montant - a.montant),
    mois: resumeParMois(inPeriode, debut, fin),
    flux: inPeriode,
  };
}
