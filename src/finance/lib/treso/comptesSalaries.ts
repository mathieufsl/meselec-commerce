/**
 * Référentiel salariés : compte 421 Pennylane (nom légal complet) ↔ identifiant Suivi.
 * Un virement de paie est rattaché à un compte 421, puis au salarié Suivi lié à ce compte.
 */

import type { DafStore, PayrollLine } from "@/finance/lib/dafTypes";

export type CompteSalarie = { numero: string; nom: string; jetons: string[] };

export function jetonsNom(texte: string): string[] {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length >= 3);
}

/** Préfixe commun (YOUNES / YOUNOUSSE → 4). */
function prefixeCommun(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/** Distance d'édition (insertions / suppressions / substitutions). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let pred = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = prev[j]!;
      const cout = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, pred + cout);
      pred = cur;
    }
  }
  return prev[b.length]!;
}

/**
 * Variante de prénom / faute de frappe.
 * - 1 lettre (ajout, oubli, substitution, inversion de deux voisines)
 * - diminutif courant si le début coïncide (Younes ↔ Younousse)
 */
export function presqueEgal(a: string, b: string): boolean {
  if (a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 4) return false;

  // Diminutif / variante (Younes / Younousse : distance 4, préfixe YOUN).
  const dist = levenshtein(a, b);
  const delta = Math.abs(a.length - b.length);
  if (minLen >= 5 && delta <= 4 && dist <= 4 && prefixeCommun(a, b) >= 4) return true;

  // Faute d'une lettre (comportement historique, jetons ≥ 5).
  if (minLen < 5 || delta > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [court, long] = a.length < b.length ? [a, b] : [b, a];
  return court.slice(i) === long.slice(i + 1);
}

/** Jetons de `cherches` présents dans `texte`, à une faute de frappe près. */
export function jetonsCommuns(cherches: string[], texte: string[]): number {
  return cherches.filter((j) => texte.some((t) => presqueEgal(t, j))).length;
}

/** Meilleur candidat, s'il est seul en tête et atteint le score minimal. */
function meilleur<T>(items: T[], score: (x: T) => number, minimum: (x: T) => number): T | null {
  let top: T | null = null;
  let topScore = 0;
  let exaequo = false;
  for (const x of items) {
    const s = score(x);
    if (s > topScore) {
      top = x;
      topScore = s;
      exaequo = false;
    } else if (s === topScore && s > 0) {
      exaequo = true;
    }
  }
  return top && !exaequo && topScore >= minimum(top) ? top : null;
}

/** Comptes de rémunérations dues par salarié (421XXX), toutes balances confondues. */
export function comptesSalaries(store: DafStore): CompteSalarie[] {
  const parNumero = new Map<string, CompteSalarie>();
  for (const rows of Object.values(store.trialBalanceRowsByMonth ?? {})) {
    for (const r of rows) {
      const numero = (r.number || "").trim();
      if (!/^421[A-Z0-9]+$/i.test(numero) || /^421\d*$/.test(numero)) continue;
      if (!parNumero.has(numero)) {
        parNumero.set(numero, { numero, nom: r.label, jetons: jetonsNom(r.label) });
      }
    }
  }
  return [...parNumero.values()].filter((c) => c.jetons.length);
}

/**
 * Compte 421 de chaque salarié Suivi (clé : identifiant ERP de la ligne de paie).
 * Le nom Suivi doit se retrouver dans le nom légal du compte (deux mots, ou tout le nom s'il
 * n'en a qu'un) ; un compte ne sert qu'un salarié, le plus ressemblant.
 */
export function associerComptesSalaries(
  lines: PayrollLine[],
  comptes: CompteSalarie[],
): Map<string, CompteSalarie> {
  const propositions = lines.flatMap((line) => {
    const jetons = jetonsNom(line.fullName);
    const compte = meilleur(
      comptes,
      (c) => jetonsCommuns(jetons, c.jetons),
      () => Math.min(2, jetons.length),
    );
    return compte ? [{ id: line.id, compte, score: jetonsCommuns(jetons, compte.jetons) }] : [];
  });
  const out = new Map<string, CompteSalarie>();
  const pris = new Map<string, number>();
  for (const p of propositions.sort((a, b) => b.score - a.score)) {
    if (pris.has(p.compte.numero)) continue;
    pris.set(p.compte.numero, p.score);
    out.set(p.id, p.compte);
  }
  return out;
}

/** Compte 421 désigné par le libellé d'un virement (« Virement pour ABDULKARIM KHALED »). */
export function compteDuVirement(label: string, comptes: CompteSalarie[]): CompteSalarie | null {
  const libelle = jetonsNom(label);
  return meilleur(
    comptes,
    (c) => jetonsCommuns(c.jetons, libelle),
    (c) => Math.min(2, c.jetons.length),
  );
}
