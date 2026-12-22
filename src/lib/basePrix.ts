/** Base de prix : outils purs (normalisation, recherche, statistiques, regroupement). */

export type PrixSource = {
  id: string;
  code: string;
  nom: string;
  client: string | null;
  activite: string | null;
  annee: number | null;
  ao_id: string | null;
  fichier_reponse: string | null;
};

export type PrixPoste = {
  id: string;
  source_id: string;
  numero: string | null;
  section: string | null;
  designation: string;
  unite: string | null;
  quantite: number | null;
  pu_ht: number | null;
  montant_ht: number | null;
  famille: string | null;
  fourniture_ht: number | null;
  heures_mo: number | null;
  mo_ht: number | null;
  materiel_ht: number | null;
  sous_traitance_ht: number | null;
  marge_nette_ht: number | null;
  fournisseur: string | null;
  sous_traitant: string | null;
  fichier: string | null;
  feuille: string | null;
  article_id: string | null;
  article_variante: string | null;
  fournisseur_id: string | null;
  /** Nom harmonisé du fournisseur (ou nom saisi si non reconnu), calculé au chargement. */
  fournisseur_nom: string | null;
};

/** Fiche fournisseur harmonisée (table fournisseurs_commerciaux). */
export type Fournisseur = {
  id: string;
  nom: string;
  type_fournisseur: string | null;
  specialites: string[] | null;
};

export const TYPE_FOURNISSEUR_LABELS: Record<string, string> = {
  fabricant: "Fabricant",
  distributeur: "Distributeur",
  loueur: "Loueur",
  sous_traitant: "Sous-traitant",
  bureau_etudes: "Bureau d'études",
  autre: "Autre",
};

/** Article type du référentiel (table prix_articles). */
export type ArticleRef = {
  id: string;
  code: string;
  libelle: string;
  activite: string | null;
  famille: string | null;
  unite: string | null;
  variante: string | null;
  priorite: number;
};

export const ACTIVITE_LABELS: Record<string, string> = {
  ep: "Éclairage public",
  vrd: "VRD",
  cfo: "CFO",
  illuminations: "Illuminations",
};

export const FAMILLE_LABELS: Record<string, string> = {
  genie_civil: "Génie civil",
  maintenance: "Maintenance",
  luminaires: "Luminaires",
  reseaux: "Réseaux",
  armoires_coffrets: "Armoires et coffrets",
  supports: "Supports",
  prestations_chantier: "Prestations de chantier",
  illuminations: "Illuminations",
  location_materiel: "Location de matériel",
  main_oeuvre: "Main-d'œuvre",
  etudes_donnees: "Études et données",
  astreinte: "Astreinte",
  tournee: "Tournées",
};

/** Minuscules, sans accents ni ponctuation, espaces réduits. */
export function normaliserTexte(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9²³]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const UNITES: Record<string, string> = {
  m: "ml",
  ml: "ml",
  "m l": "ml",
  mll: "ml",
  "metre lineaire": "ml",
  "metres lineaires": "ml",
  m2: "m²",
  "m²": "m²",
  m3: "m³",
  "m³": "m³",
  u: "u",
  un: "u",
  unite: "u",
  pce: "u",
  piece: "u",
  nb: "u",
  f: "forfait",
  ft: "forfait",
  ff: "forfait",
  fft: "forfait",
  forfait: "forfait",
  ens: "ensemble",
  ensemble: "ensemble",
  h: "heure",
  heure: "heure",
  heures: "heure",
  j: "jour",
  jour: "jour",
  jours: "jour",
  t: "tonne",
  tonne: "tonne",
  kg: "kg",
};

/** Unité harmonisée (ml, m², u, forfait…), ou « — » si absente. */
export function normaliserUnite(u: string | null | undefined): string {
  const n = normaliserTexte(u);
  if (!n) return "—";
  return UNITES[n] ?? n;
}

/** Mots de la recherche, normalisés. */
export function motsRecherche(q: string): string[] {
  return normaliserTexte(q).split(" ").filter(Boolean);
}

/** Vrai si tous les mots sont présents dans le texte normalisé. */
export function correspond(texteNormalise: string, mots: string[]): boolean {
  return mots.every((m) => texteNormalise.includes(m));
}

export type Stats = {
  n: number;
  min: number;
  max: number;
  mediane: number;
  q1: number;
  q3: number;
  moyenne: number;
};

function quantile(sorted: number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(pos)] ?? 0;
  const hi = sorted[Math.ceil(pos)] ?? lo;
  return lo + (hi - lo) * (pos - Math.floor(pos));
}

export function statistiques(valeurs: number[]): Stats | null {
  const v = valeurs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  return {
    n: v.length,
    min: v[0] ?? 0,
    max: v[v.length - 1] ?? 0,
    mediane: quantile(v, 0.5),
    q1: quantile(v, 0.25),
    q3: quantile(v, 0.75),
    moyenne: v.reduce((a, b) => a + b, 0) / v.length,
  };
}

/** Une ligne a un détail de prix si on connaît l'achat ou la main-d'œuvre. */
export function aDetail(p: Pick<PrixPoste, "fourniture_ht" | "mo_ht" | "heures_mo">): boolean {
  return p.fourniture_ht != null || p.mo_ht != null || p.heures_mo != null;
}

/** Marge nette en % du prix de vente, si connue. */
export function margePct(p: Pick<PrixPoste, "marge_nette_ht" | "pu_ht">): number | null {
  if (p.marge_nette_ht == null || !p.pu_ht) return null;
  return (p.marge_nette_ht / p.pu_ht) * 100;
}

export type Article = {
  cle: string;
  designation: string;
  unite: string;
  postes: PrixPoste[];
  nbSources: number;
  stats: Stats | null;
};

/** Regroupe les lignes de même libellé (normalisé) et même unité. */
export function regrouperArticles(postes: PrixPoste[]): Article[] {
  const map = new Map<string, PrixPoste[]>();
  for (const p of postes) {
    const cle = `${normaliserTexte(p.designation)}|${normaliserUnite(p.unite)}`;
    const arr = map.get(cle);
    if (arr) arr.push(p);
    else map.set(cle, [p]);
  }
  const out: Article[] = [];
  for (const [cle, arr] of map) {
    const premier = arr[0];
    if (!premier) continue;
    out.push({
      cle,
      designation: premier.designation,
      unite: normaliserUnite(premier.unite),
      postes: arr,
      nbSources: new Set(arr.map((p) => p.source_id)).size,
      stats: statistiques(arr.map((p) => p.pu_ht ?? NaN)),
    });
  }
  return out;
}

const MOTS_VIDES = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "et",
  "en",
  "a",
  "au",
  "aux",
  "un",
  "une",
  "pour",
  "sur",
  "y",
  "compris",
  "par",
  "dans",
  "ou",
  "avec",
  "d",
  "l",
  "yc",
]);

export function motsSignificatifs(s: string): Set<string> {
  return new Set(
    normaliserTexte(s)
      .split(" ")
      .filter((m) => m.length > 1 && !MOTS_VIDES.has(m)),
  );
}

/** Similarité de Jaccard entre deux ensembles de mots. */
export function similarite(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const m of a) if (b.has(m)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Lignes au libellé proche (même unité), hors lignes exclues, les plus proches d'abord. */
export function prixComparables(
  reference: Pick<PrixPoste, "designation" | "unite">,
  postes: PrixPoste[],
  exclure: Set<string>,
  seuil = 0.45,
  max = 25,
): Array<{ poste: PrixPoste; score: number }> {
  const ref = motsSignificatifs(reference.designation);
  const unite = normaliserUnite(reference.unite);
  const out: Array<{ poste: PrixPoste; score: number }> = [];
  for (const p of postes) {
    if (exclure.has(p.id) || normaliserUnite(p.unite) !== unite) continue;
    const score = similarite(ref, motsSignificatifs(p.designation));
    if (score >= seuil) out.push({ poste: p, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

function csvCell(v: unknown): string {
  if (v == null) return "";
  const s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Export CSV (séparateur « ; », décimales à virgule) lisible par Excel. */
export function exporterCsv(postes: PrixPoste[], sources: Map<string, PrixSource>): string {
  const entete = [
    "AO",
    "Client",
    "Activité",
    "Année",
    "N°",
    "Désignation",
    "Unité",
    "Quantité",
    "PU HT",
    "Montant HT",
    "Famille",
    "Achat fourniture HT",
    "Heures MO",
    "MO HT",
    "Matériel HT",
    "Sous-traitance HT",
    "Marge nette HT",
    "Fournisseur",
    "Fichier",
  ];
  const lignes = postes.map((p) => {
    const s = sources.get(p.source_id);
    return [
      s?.nom,
      s?.client,
      s?.activite ? (ACTIVITE_LABELS[s.activite] ?? s.activite) : "",
      s?.annee,
      p.numero,
      p.designation,
      p.unite,
      p.quantite,
      p.pu_ht,
      p.montant_ht,
      p.famille ? (FAMILLE_LABELS[p.famille] ?? p.famille) : "",
      p.fourniture_ht,
      p.heures_mo,
      p.mo_ht,
      p.materiel_ht,
      p.sous_traitance_ht,
      p.marge_nette_ht,
      p.fournisseur,
      p.fichier,
    ]
      .map(csvCell)
      .join(";");
  });
  return "\uFEFF" + [entete.join(";"), ...lignes].join("\r\n");
}

/** « 5,00 m » → « 5 m », « 2,50 m » → « 2,5 m ». */
export function normaliserVariante(v: string | null | undefined): string | null {
  if (!v) return null;
  return v.replace(/,(\d*?)0+(?=\D|$)/, (_m, d: string) => (d ? `,${d}` : "")).trim();
}

function nombreDe(v: string): number {
  const m = v.match(/^(\d+)(?:x(\d+))?(?:,(\d+))?/);
  if (!m) return Number.POSITIVE_INFINITY;
  return Number(m[1]) * 1000 + Number(m[2] ?? 0) + Number(`0.${m[3] ?? 0}`);
}

export type GroupeVariante = { variante: string; postes: PrixPoste[]; stats: Stats | null };

export type SyntheseArticle = {
  ref: ArticleRef;
  postes: PrixPoste[];
  nbSources: number;
  uniteMaj: string;
  nbUniteMaj: number;
  stats: Stats | null;
  variantes: GroupeVariante[];
};

/** Unité la plus fréquente d'un ensemble de lignes. */
export function uniteMajoritaire(postes: PrixPoste[]): [string, number] {
  const c = new Map<string, number>();
  for (const p of postes) {
    const u = normaliserUnite(p.unite);
    c.set(u, (c.get(u) ?? 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["—", 0];
}

/** Regroupe les lignes par article type, avec statistiques sur l'unité principale et par variante. */
export function syntheseReferentiel(postes: PrixPoste[], refs: ArticleRef[]): SyntheseArticle[] {
  const parId = new Map<string, PrixPoste[]>();
  for (const p of postes) {
    if (!p.article_id) continue;
    const arr = parId.get(p.article_id);
    if (arr) arr.push(p);
    else parId.set(p.article_id, [p]);
  }
  const out: SyntheseArticle[] = [];
  for (const ref of refs) {
    const arr = parId.get(ref.id);
    if (!arr?.length) continue;
    const [uniteMaj, nbUniteMaj] = uniteMajoritaire(arr);
    const surUnite = arr.filter((p) => normaliserUnite(p.unite) === uniteMaj);
    const parVar = new Map<string, PrixPoste[]>();
    for (const p of surUnite) {
      const v = normaliserVariante(p.article_variante);
      if (!v) continue;
      const g = parVar.get(v);
      if (g) g.push(p);
      else parVar.set(v, [p]);
    }
    out.push({
      ref,
      postes: arr,
      nbSources: new Set(arr.map((p) => p.source_id)).size,
      uniteMaj,
      nbUniteMaj,
      stats: statistiques(surUnite.map((p) => p.pu_ht ?? NaN)),
      variantes: [...parVar.entries()]
        .map(([variante, g]) => ({
          variante,
          postes: g,
          stats: statistiques(g.map((p) => p.pu_ht ?? NaN)),
        }))
        .sort((a, b) => nombreDe(a.variante) - nombreDe(b.variante)),
    });
  }
  return out;
}

/** Prix de vente divisé par le prix d'achat de la fourniture (1,40 = vendu 40 % au-dessus de l'achat). */
export function coefVente(p: Pick<PrixPoste, "pu_ht" | "fourniture_ht">): number | null {
  if (!p.pu_ht || !p.fourniture_ht || p.fourniture_ht <= 0) return null;
  return p.pu_ht / p.fourniture_ht;
}

function moyenne(v: number[]): number | null {
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export type LigneFournisseurArticle = {
  cle: string;
  libelle: string;
  postes: PrixPoste[];
  achat: Stats | null;
  vente: Stats | null;
  coef: Stats | null;
};

export type SyntheseFournisseur = {
  fournisseur: Fournisseur;
  postes: PrixPoste[];
  nbSources: number;
  nbAvecAchat: number;
  coef: Stats | null;
  margeMoy: number | null;
  articles: LigneFournisseurArticle[];
};

/** Regroupe les lignes par fournisseur, puis par article type (ou libellé si non rattaché). */
export function syntheseFournisseurs(
  postes: PrixPoste[],
  fournisseurs: Fournisseur[],
  refById: Map<string, ArticleRef>,
): SyntheseFournisseur[] {
  const parF = new Map<string, PrixPoste[]>();
  for (const p of postes) {
    if (!p.fournisseur_id) continue;
    const arr = parF.get(p.fournisseur_id);
    if (arr) arr.push(p);
    else parF.set(p.fournisseur_id, [p]);
  }
  const out: SyntheseFournisseur[] = [];
  for (const f of fournisseurs) {
    const arr = parF.get(f.id);
    if (!arr?.length) continue;
    const parA = new Map<string, { libelle: string; postes: PrixPoste[] }>();
    for (const p of arr) {
      const ref = p.article_id ? refById.get(p.article_id) : undefined;
      const cle = ref ? ref.id : `lib:${normaliserTexte(p.designation)}`;
      const g = parA.get(cle);
      if (g) g.postes.push(p);
      else parA.set(cle, { libelle: ref?.libelle ?? p.designation, postes: [p] });
    }
    const coefs = arr.map(coefVente).filter((c): c is number => c != null);
    out.push({
      fournisseur: f,
      postes: arr,
      nbSources: new Set(arr.map((p) => p.source_id)).size,
      nbAvecAchat: arr.filter((p) => p.fourniture_ht != null).length,
      coef: statistiques(coefs),
      margeMoy: moyenne(arr.map(margePct).filter((m): m is number => m != null)),
      articles: [...parA.entries()]
        .map(([cle, g]) => ({
          cle,
          libelle: g.libelle,
          postes: g.postes,
          achat: statistiques(g.postes.map((p) => p.fourniture_ht ?? NaN)),
          vente: statistiques(g.postes.map((p) => p.pu_ht ?? NaN)),
          coef: statistiques(g.postes.map(coefVente).filter((c): c is number => c != null)),
        }))
        .sort((a, b) => b.postes.length - a.postes.length),
    });
  }
  return out.sort((a, b) => b.postes.length - a.postes.length);
}
