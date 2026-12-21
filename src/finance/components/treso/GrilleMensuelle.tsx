import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addMonthsIso,
  fmtMois,
  monthEndIso,
  monthStartIso,
  isoToUtc,
} from "@/finance/lib/treso/dates";
import type { FluxCategorie, FluxSens, TresoFlux } from "@/finance/lib/treso/types";
import type { TresoTimeline } from "@/finance/lib/treso/engine";
import { euroK } from "@/finance/components/treso/Flottaison";
import {
  TRESO_FORECAST_COMPTE_ALIASES,
  TRESO_FORECAST_TEMPLATE,
  TRESO_FORECAST_TIERS_COMPTES,
  type TresoForecastTemplateRow,
} from "@/finance/data/tresoForecastTemplate";

/**
 * Grille mensuelle alignée sur « Tréso Forecast TTC » / pivot « Tréso TCD »
 * (Pilotage_MESELEC) : intitulés de lignes + mois en F/R.
 */

/** Comme Excel Tréso Forecast : R = déjà passé en banque / marqué réalisé ; F = le reste prévu. */
function estRealise(f: TresoFlux): boolean {
  return f.statut === "realise" || f.source === "banque";
}

/** « Janvier 2026 » — intitulé colonne du pivot Tréso TCD. */
function fmtMoisTcd(iso: string): string {
  const s = new Date(isoToUtc(iso)).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function normalizeCompte(c: string | undefined | null): string {
  return (c || "").trim().toUpperCase().replace(/\s+/g, "");
}

/** Fallback catégorie → compte Excel quand le flux n’a pas de n° de compte. */
const CATEGORIE_COMPTE_FALLBACK: Partial<Record<FluxCategorie, string>> = {
  salaires: "421",
  charges_sociales: "431000000",
  tva: "445",
  is: "IS",
  affacturage: "467200000",
  apport: "451",
  pret: "451",
  investissement: "218200000",
  /** Dépenses sans compte PCG → agrégées dans Achats (puis total Décaissements). */
  fournisseurs: "601000000",
  sous_traitants: "604150000",
  loyer: "613210000",
  leasing: "612210000",
  emprunt: "627000000",
};

type MonthCol = {
  key: string;
  label: string;
  start: string;
  end: string;
  soldeDebut: number;
  soldeFin: number;
};

type FrSplit = { f: number; r: number };

function euroCell(n: number, opts?: { signed?: boolean; muteZero?: boolean }) {
  if (opts?.muteZero && Math.abs(n) < 0.5) return "";
  if (!opts?.signed) return euroK(n);
  const abs = euroK(Math.abs(n));
  if (n > 0.5) return `+${abs}`;
  if (n < -0.5) return `−${abs}`;
  return "";
}

type CompteMatcher = {
  rowId: string;
  /** Préfixes acceptés, du plus long au plus court. */
  prefixes: string[];
};

function buildMatchers(template: TresoForecastTemplateRow[]): CompteMatcher[] {
  const seenComptes = new Set<string>();
  const out: CompteMatcher[] = [];
  for (const row of template) {
    if (row.kind !== "account" || !row.compte) continue;
    const key = normalizeCompte(row.compte);
    // Une seule ligne Excel par n° (les doublons annexes Factor restent structurels).
    if (seenComptes.has(key)) continue;
    seenComptes.add(key);
    const aliases = (TRESO_FORECAST_COMPTE_ALIASES[row.compte] || []).map(normalizeCompte);
    const prefixes = [...new Set([key, ...aliases])].sort((a, b) => b.length - a.length);
    out.push({ rowId: row.id, prefixes });
  }
  // Matchers triés : préfixe le plus long d’abord (toutes lignes confondues).
  return out.sort((a, b) => (b.prefixes[0]?.length ?? 0) - (a.prefixes[0]?.length ?? 0));
}

function matchRowId(compte: string, matchers: CompteMatcher[]): string | null {
  if (!compte) return null;
  let best: { rowId: string; len: number } | null = null;
  for (const m of matchers) {
    for (const p of m.prefixes) {
      if (compte === p || compte.startsWith(p)) {
        if (!best || p.length > best.len) best = { rowId: m.rowId, len: p.length };
      }
    }
  }
  return best?.rowId ?? null;
}

/** Comptes « fourre-tout » : on préfère un match par nom de tiers s'il existe. */
const COMPTES_GENERIQUES = new Set(
  ["601000000", "604070000", "604150000", "622609000", "651106000", "626700000"].map(
    normalizeCompte,
  ),
);

function normalizeTiers(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

type TiersMatcher = { token: string; rowId: string; compte: string };

/** Extrait le nom après « - » dans le libellé Excel (ex. « Honoraires - EXACO »). */
function tiersTokenFromLibelle(libelle: string): string | null {
  const m = libelle.match(/\s[-–—]\s+(.+)$/);
  if (!m) return null;
  const raw = m[1]!.replace(/\s+\d+$/, "").trim(); // « CISSE LAGANE 1 » → « CISSE LAGANE »
  if (!raw || /^(autre|autres|autoliquide)$/i.test(raw)) return null;
  return normalizeTiers(raw);
}

function buildTiersMatchers(template: TresoForecastTemplateRow[]): TiersMatcher[] {
  const out: TiersMatcher[] = [];
  const seen = new Set<string>();
  for (const row of template) {
    if (row.kind !== "account" || !row.compte) continue;
    const token = tiersTokenFromLibelle(row.libelle);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push({ token, rowId: row.id, compte: row.compte });
  }
  // Alias explicites (GRENKE, SAGE…) → compte Excel, puis rowId via compte.
  for (const [alias, compte] of Object.entries(TRESO_FORECAST_TIERS_COMPTES)) {
    const token = normalizeTiers(alias);
    if (seen.has(token)) continue;
    const row = template.find(
      (r) => r.kind === "account" && normalizeCompte(r.compte) === normalizeCompte(compte),
    );
    if (!row) continue;
    seen.add(token);
    out.push({ token, rowId: row.id, compte });
  }
  return out.sort((a, b) => b.token.length - a.token.length);
}

function matchTiersRowId(haystack: string, matchers: TiersMatcher[]): TiersMatcher | null {
  const h = normalizeTiers(haystack);
  if (!h) return null;
  for (const m of matchers) {
    if (h === m.token || h.includes(m.token) || m.token.includes(h)) return m;
  }
  return null;
}

/**
 * Compte Excel cible : n° PCG précis > nom de tiers (SCI REFT, SAGE…) >
 * fallback catégorie (Achats 601…).
 */
function resolveFluxPlacement(
  f: TresoFlux,
  compteMatchers: CompteMatcher[],
  tiersMatchers: TiersMatcher[],
): { rowId: string | null; compte: string } {
  const direct = normalizeCompte(f.compte);
  const byCompte = direct ? matchRowId(direct, compteMatchers) : null;
  const precise = Boolean(byCompte && direct && !COMPTES_GENERIQUES.has(direct));

  const hay = [f.tiers, f.compteLabel, f.libelle].filter(Boolean).join(" ");
  const byTiers = hay ? matchTiersRowId(hay, tiersMatchers) : null;

  if (precise && byCompte) return { rowId: byCompte, compte: direct };
  if (byTiers) return { rowId: byTiers.rowId, compte: normalizeCompte(byTiers.compte) };
  if (byCompte && direct) return { rowId: byCompte, compte: direct };

  const fb = CATEGORIE_COMPTE_FALLBACK[f.categorie];
  const fallback = fb ? normalizeCompte(fb) : "";
  return {
    rowId: fallback ? matchRowId(fallback, compteMatchers) : null,
    compte: fallback,
  };
}

/** Déduit sens + catégorie tréso depuis un n° de compte Excel. */
export function inferFluxDepuisCompte(compte: string | undefined): {
  sens: FluxSens;
  categorie: FluxCategorie;
  affacture?: boolean;
} {
  const c = normalizeCompte(compte);
  if (!c) return { sens: "sortie", categorie: "fournisseurs" };
  if (c.startsWith("467") || c.startsWith("411"))
    return { sens: "entree", categorie: "prive", affacture: c.startsWith("467") };
  if (c.startsWith("706") || c.startsWith("70") || c.startsWith("74") || c.startsWith("471"))
    return { sens: "entree", categorie: "prive" };
  if (c.startsWith("421") || c.startsWith("641")) return { sens: "sortie", categorie: "salaires" };
  if (c.startsWith("43") || c.startsWith("645") || c.startsWith("647"))
    return { sens: "sortie", categorie: "charges_sociales" };
  if (c.startsWith("445")) return { sens: "sortie", categorie: "tva" };
  if (c.startsWith("613")) return { sens: "sortie", categorie: "loyer" };
  if (c.startsWith("612")) return { sens: "sortie", categorie: "leasing" };
  if (c.startsWith("627") || c.startsWith("661")) return { sens: "sortie", categorie: "emprunt" };
  if (c.startsWith("6041") || c.startsWith("6042"))
    return { sens: "sortie", categorie: "sous_traitants" };
  if (c.startsWith("451") || c.startsWith("455")) return { sens: "entree", categorie: "apport" };
  return { sens: "sortie", categorie: "fournisseurs" };
}

export type GrilleCellContext = {
  date: string;
  dateEmission: string;
  sens: FluxSens;
  categorie: FluxCategorie;
  libelle: string;
  compte?: string;
  tauxTva: number;
  affacture?: boolean;
  monthStart: string;
  monthEnd: string;
};

export function GrilleMensuelle({
  flux,
  timeline,
  today,
  seuil,
  onSelectFlux,
}: {
  flux: TresoFlux[];
  timeline: TresoTimeline;
  today: string;
  seuil: number;
  plafond: number;
  /**
   * Clic case F (prévu) : ouvre le panneau détail des flux du mois/compte.
   * `context` sert à préremplir un éventuel « Ajouter » dans le panneau.
   */
  onSelectFlux: (list: TresoFlux[], context?: GrilleCellContext) => void;
}) {
  /** false = masquer les comptes Excel sans mouvement sur la période. */
  const [showEmpty, setShowEmpty] = useState(false);

  const months = useMemo(() => {
    const first = timeline.days[0]?.date ?? today;
    const last = timeline.days[timeline.days.length - 1]?.date ?? today;
    const cols: MonthCol[] = [];
    let cursor = monthStartIso(first);
    const endLimit = monthStartIso(last);
    while (cursor <= endLimit && cols.length < 24) {
      const end = monthEndIso(cursor);
      const key = cursor.slice(0, 7);
      const dayStart = timeline.days.find((d) => d.date >= cursor);
      const dayEnd =
        [...timeline.days].reverse().find((d) => d.date <= end) ??
        timeline.days.find((d) => d.date >= end);
      cols.push({
        key,
        label: fmtMoisTcd(cursor),
        start: cursor,
        end,
        soldeDebut: dayStart ? dayStart.solde - dayStart.entrees + dayStart.sorties : 0,
        soldeFin: dayEnd?.solde ?? 0,
      });
      cursor = addMonthsIso(cursor, 1, 1);
    }
    return cols;
  }, [timeline, today]);

  const matchers = useMemo(() => buildMatchers(TRESO_FORECAST_TEMPLATE), []);
  const tiersMatchers = useMemo(() => buildTiersMatchers(TRESO_FORECAST_TEMPLATE), []);

  const { byRowMonth, horsMaquette, assignedIds } = useMemo(() => {
    const byRowMonth = new Map<string, Map<string, FrSplit>>();
    const hors: TresoFlux[] = [];
    const assigned = new Set<string>();

    const bump = (rowId: string, monthKey: string, real: boolean, montant: number) => {
      let m = byRowMonth.get(rowId);
      if (!m) {
        m = new Map();
        byRowMonth.set(rowId, m);
      }
      const cur = m.get(monthKey) ?? { f: 0, r: 0 };
      if (real) cur.r += montant;
      else cur.f += montant;
      m.set(monthKey, cur);
    };

    for (const f of flux) {
      const monthKey = f.date.slice(0, 7);
      const { rowId } = resolveFluxPlacement(f, matchers, tiersMatchers);
      if (!rowId) {
        hors.push(f);
        continue;
      }
      assigned.add(f.id);
      bump(rowId, monthKey, estRealise(f), f.montant);
    }
    return { byRowMonth, horsMaquette: hors, assignedIds: assigned };
  }, [flux, matchers, tiersMatchers]);

  const rowHasData = (rowId: string) => {
    const m = byRowMonth.get(rowId);
    if (!m) return false;
    for (const v of m.values()) {
      if (Math.abs(v.f) > 0.5 || Math.abs(v.r) > 0.5) return true;
    }
    return false;
  };

  /**
   * Comme Excel « Compte courant » (451) = SUM des C/C enfants.
   * Groupes Encaissements / Décaissements = somme des comptes descendants
   * (+ flux hors maquette du même sens).
   */
  const childAccountIds = useMemo(() => {
    const map = new Map<string, string[]>();
    for (let i = 0; i < TRESO_FORECAST_TEMPLATE.length; i++) {
      const row = TRESO_FORECAST_TEMPLATE[i]!;
      if (row.kind === "account" && row.compte === "451") {
        const kids: string[] = [];
        for (let j = i + 1; j < TRESO_FORECAST_TEMPLATE.length; j++) {
          const n = TRESO_FORECAST_TEMPLATE[j]!;
          if (n.kind !== "account") break;
          kids.push(n.id);
        }
        map.set(row.id, kids);
        continue;
      }
      if (row.kind !== "group") continue;
      const kids: string[] = [];
      for (let j = i + 1; j < TRESO_FORECAST_TEMPLATE.length; j++) {
        const n = TRESO_FORECAST_TEMPLATE[j]!;
        // Sous-groupe (ex. Dettes sociales) : on continue. Nouveau bloc majeur : on s'arrête.
        if (n.kind === "balance") break;
        if (
          n.kind === "group" &&
          /^(Encaissements|Décaissements|IS\b|Treso|Facture)/i.test(n.libelle)
        ) {
          break;
        }
        if (n.kind === "account") kids.push(n.id);
      }
      if (kids.length) map.set(row.id, kids);
    }
    return map;
  }, []);

  /** Groupes qui absorbent aussi le hors-maquette (même sens cash). */
  const groupSensHors: Partial<Record<string, "entree" | "sortie">> = {
    r15: "entree", // Encaissements d'exploitation
    r21: "sortie", // Décaissements d'exploitation
  };

  const horsByMonthSens = useMemo(() => {
    const map = new Map<string, { entree: FrSplit; sortie: FrSplit }>();
    for (const f of horsMaquette) {
      const k = f.date.slice(0, 7);
      const bucket = map.get(k) ?? {
        entree: { f: 0, r: 0 },
        sortie: { f: 0, r: 0 },
      };
      const side = f.sens === "entree" ? bucket.entree : bucket.sortie;
      if (estRealise(f)) side.r += f.montant;
      else side.f += f.montant;
      map.set(k, bucket);
    }
    return map;
  }, [horsMaquette]);

  const valueFor = (rowId: string, monthKey: string): FrSplit => {
    const own = byRowMonth.get(rowId)?.get(monthKey) ?? { f: 0, r: 0 };
    const kids = childAccountIds.get(rowId);
    let sum = own;
    if (kids?.length) {
      sum = kids.reduce(
        (acc, id) => {
          const v = byRowMonth.get(id)?.get(monthKey) ?? { f: 0, r: 0 };
          return { f: acc.f + v.f, r: acc.r + v.r };
        },
        { f: own.f, r: own.r },
      );
    }
    const sensHors = groupSensHors[rowId];
    if (sensHors) {
      const h = horsByMonthSens.get(monthKey)?.[sensHors] ?? { f: 0, r: 0 };
      sum = { f: sum.f + h.f, r: sum.r + h.r };
    }
    return sum;
  };

  const contextPourCase = (row: TresoForecastTemplateRow, m: MonthCol): GrilleCellContext => {
    const inferred = inferFluxDepuisCompte(row.compte);
    const echeance = m.end < today ? today : m.end;
    return {
      date: echeance,
      dateEmission: m.start > today ? m.start : today,
      sens: inferred.sens,
      categorie: inferred.categorie,
      libelle: row.libelle,
      ...(row.compte ? { compte: row.compte } : {}),
      tauxTva: row.tva ?? 0.2,
      ...(inferred.affacture != null ? { affacture: inferred.affacture } : {}),
      monthStart: m.start,
      monthEnd: m.end,
    };
  };

  const openCell = (row: TresoForecastTemplateRow, m: MonthCol, kind: "F" | "R") => {
    const kids = childAccountIds.get(row.id);
    const targetIds = new Set(kids?.length ? kids : [row.id]);
    const list = flux.filter((f) => {
      if (f.date < m.start || f.date > m.end) return false;
      if (kind === "R" ? !estRealise(f) : estRealise(f)) return false;
      const { rowId } = resolveFluxPlacement(f, matchers, tiersMatchers);
      return rowId != null && targetIds.has(rowId);
    });
    // F : toujours ouvrir (même vide) → formulaire « Prévoir » si aucune ligne.
    if (kind === "F") {
      onSelectFlux(list, contextPourCase(row, m));
      return;
    }
    if (list.length) onSelectFlux(list);
  };

  const openHors = (m: MonthCol, kind: "F" | "R", sens?: "entree" | "sortie") => {
    const list = horsMaquette.filter((f) => {
      if (f.date < m.start || f.date > m.end) return false;
      if (sens && f.sens !== sens) return false;
      return kind === "R" ? estRealise(f) : !estRealise(f);
    });
    if (list.length) onSelectFlux(list);
  };

  const openGroup = (row: TresoForecastTemplateRow, m: MonthCol, kind: "F" | "R") => {
    const kids = new Set(childAccountIds.get(row.id) ?? []);
    const sensHors = groupSensHors[row.id];
    const list = flux.filter((f) => {
      if (f.date < m.start || f.date > m.end) return false;
      if (kind === "R" ? !estRealise(f) : estRealise(f)) return false;
      const { rowId } = resolveFluxPlacement(f, matchers, tiersMatchers);
      if (rowId && kids.has(rowId)) return true;
      if (sensHors && !rowId && f.sens === sensHors) return true;
      return false;
    });
    if (kind === "F") {
      const sens = sensHors ?? "sortie";
      onSelectFlux(list, {
        date: m.end < today ? today : m.end,
        dateEmission: m.start > today ? m.start : today,
        sens,
        categorie: sens === "entree" ? "prive" : "fournisseurs",
        libelle: row.libelle,
        tauxTva: 0.2,
        monthStart: m.start,
        monthEnd: m.end,
      });
      return;
    }
    if (list.length) onSelectFlux(list);
  };

  const visibleRows = TRESO_FORECAST_TEMPLATE.filter((row) => {
    if (showEmpty) return true;
    if (row.kind === "section" || row.kind === "group" || row.kind === "balance") return true;
    if (row.compte === "451") return true;
    return rowHasData(row.id);
  });

  const horsByMonth = useMemo(() => {
    const map = new Map<string, FrSplit>();
    for (const f of horsMaquette) {
      const k = f.date.slice(0, 7);
      const cur = map.get(k) ?? { f: 0, r: 0 };
      if (estRealise(f)) cur.r += f.montant;
      else cur.f += f.montant;
      map.set(k, cur);
    }
    return map;
  }, [horsMaquette]);

  /** Mois sticky en haut ; une seule colonne figée à gauche (libellé) pour éviter les chevauchements. */
  const thMois =
    "sticky top-0 z-20 border-b border-border/60 bg-muted px-1.5 py-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground";
  const thFr =
    "sticky top-8 z-20 border-b border-border/60 px-1 py-1 text-center text-[10px] font-bold tracking-wide text-white";
  const thLib =
    "sticky left-0 top-0 z-30 border-b border-r border-border/60 bg-muted px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]";
  const tdLib =
    "sticky left-0 z-10 border-r border-border/50 bg-card px-3 py-1.5 text-left shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <p className="inline-flex flex-wrap items-center gap-1.5">
          Maquette Excel « Tréso Forecast TTC » → pivot « Tréso TCD » :
          <FrBadge kind="F" />
          <span>= prévu</span>
          <span className="text-border">·</span>
          <FrBadge kind="R" />
          <span>= réalisé (banque / marqué).</span>
          <span>Rouge = sous le seuil ({euroK(seuil)}).</span>
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button asChild type="button" size="sm" variant="secondary" className="h-7 text-[11px]">
            <Link to="/finance/analytique/budget" search={{ tab: "treso" }}>
              Éditer le budget
            </Link>
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-2 py-1">
            <input
              type="checkbox"
              className="accent-primary"
              checked={showEmpty}
              onChange={(e) => setShowEmpty(e.target.checked)}
            />
            Afficher tous les comptes Excel
          </label>
        </div>
      </div>
      <div className="max-h-[min(70dvh,calc(100dvh-11rem))] overflow-auto rounded-lg border border-border/70 bg-card">
        <table className="w-full min-w-[960px] border-separate border-spacing-0 text-xs tabular-nums">
          <thead>
            <tr>
              <th rowSpan={2} className={cn(thLib, "min-w-[16rem] max-w-[20rem] align-bottom")}>
                Libellé
                <span className="mt-0.5 block font-normal normal-case tracking-normal text-muted-foreground/80">
                  compte · affectation
                </span>
              </th>
              {months.map((m) => (
                <th key={m.key} colSpan={2} className={cn(thMois, "border-l border-border/40")}>
                  {m.label}
                </th>
              ))}
              <th colSpan={2} className={cn(thMois, "border-l border-border/40")}>
                TOTAL
              </th>
            </tr>
            <tr>
              {months.map((m) => (
                <FragmentHeader key={m.key} stickyTopClass={thFr} />
              ))}
              <FragmentHeader stickyTopClass={thFr} />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              if (row.kind === "balance") {
                const isDebut = row.libelle === "Solde initial";
                return (
                  <tr key={row.id} className="border-t border-border/50 bg-muted/30">
                    <td className={cn(tdLib, "bg-muted font-semibold")}>{row.libelle}</td>
                    {months.map((m) => {
                      const raw = isDebut ? m.soldeDebut : m.soldeFin;
                      const bad = raw < seuil;
                      return (
                        <td
                          key={m.key}
                          colSpan={2}
                          className={cn(
                            "border-l border-border/40 px-1.5 py-1.5 text-center",
                            bad ? "bg-error/10 text-error" : "text-muted-foreground",
                          )}
                        >
                          {euroCell(raw)}
                        </td>
                      );
                    })}
                    <td
                      colSpan={2}
                      className="border-l border-border/40 px-1.5 py-1.5 text-center text-muted-foreground"
                    >
                      {euroCell(
                        isDebut ? (months[0]?.soldeDebut ?? 0) : (months.at(-1)?.soldeFin ?? 0),
                      )}
                    </td>
                  </tr>
                );
              }

              if (row.kind === "section") {
                return (
                  <tr key={row.id} className="bg-muted/60">
                    <td className={cn(tdLib, "bg-muted py-2 font-bold tracking-wide")}>
                      {row.libelle}
                    </td>
                    {months.map((m) => (
                      <td
                        key={m.key}
                        colSpan={2}
                        className="border-l border-border/40 bg-muted/60"
                      />
                    ))}
                    <td colSpan={2} className="border-l border-border/40 bg-muted/60" />
                  </tr>
                );
              }

              if (row.kind === "group") {
                const splits = months.map((m) => valueFor(row.id, m.key));
                const tot = splits.reduce((a, s) => ({ f: a.f + s.f, r: a.r + s.r }), {
                  f: 0,
                  r: 0,
                });
                const hasTotal = Boolean(
                  childAccountIds.get(row.id)?.length || groupSensHors[row.id],
                );
                return (
                  <tr key={row.id} className="bg-muted/25">
                    <td className={cn(tdLib, "bg-muted/80 font-semibold")}>
                      {row.libelle}
                      {row.id === "r21" ? (
                        <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                          (somme des flux sorties)
                        </span>
                      ) : null}
                    </td>
                    {hasTotal
                      ? months.map((m, i) => (
                          <FrCells
                            key={m.key}
                            f={splits[i]!.f}
                            r={splits[i]!.r}
                            onF={() => openGroup(row, m, "F")}
                            onR={() => openGroup(row, m, "R")}
                          />
                        ))
                      : months.map((m) => (
                          <td key={m.key} colSpan={2} className="border-l border-border/40" />
                        ))}
                    {hasTotal ? (
                      <FrCells f={tot.f} r={tot.r} />
                    ) : (
                      <td colSpan={2} className="border-l border-border/40" />
                    )}
                  </tr>
                );
              }

              // account
              const splits = months.map((m) => valueFor(row.id, m.key));
              const tot = splits.reduce((a, s) => ({ f: a.f + s.f, r: a.r + s.r }), {
                f: 0,
                r: 0,
              });
              const isParent = row.compte === "451";
              const meta = [
                row.compte,
                row.tva != null ? pctTva(row.tva) : null,
                row.affectation || null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <tr key={row.id} className="hover:bg-muted/20">
                  <td
                    className={cn(
                      tdLib,
                      isParent ? "font-semibold" : "font-normal text-foreground/90",
                    )}
                  >
                    <div className="truncate" title={row.libelle}>
                      {row.libelle}
                    </div>
                    {meta ? (
                      <div className="truncate text-[10px] text-muted-foreground" title={meta}>
                        {meta}
                      </div>
                    ) : null}
                  </td>
                  {months.map((m, i) => (
                    <FrCells
                      key={m.key}
                      f={splits[i]!.f}
                      r={splits[i]!.r}
                      onF={() => openCell(row, m, "F")}
                      onR={() => openCell(row, m, "R")}
                    />
                  ))}
                  <FrCells f={tot.f} r={tot.r} />
                </tr>
              );
            })}

            {horsMaquette.length > 0 ? (
              <tr className="border-t-2 border-warning/40 bg-warning/5">
                <td className={cn(tdLib, "bg-warning/10 font-medium text-warning")}>
                  Hors maquette Excel ({horsMaquette.length} flux · non affectés)
                </td>
                {months.map((m) => {
                  const s = horsByMonth.get(m.key) ?? { f: 0, r: 0 };
                  return (
                    <FrCells
                      key={m.key}
                      f={s.f}
                      r={s.r}
                      onF={() => openHors(m, "F")}
                      onR={() => openHors(m, "R")}
                      tone="warn"
                    />
                  );
                })}
                <FrCells
                  f={[...horsByMonth.values()].reduce((a, s) => a + s.f, 0)}
                  r={[...horsByMonth.values()].reduce((a, s) => a + s.r, 0)}
                  tone="warn"
                />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Flux rattachés : {assignedIds.size}/{flux.length}. Case{" "}
        <span className="font-semibold text-sky-700">F</span> vide = prévoir une dépense ; F remplie
        = détail. Scroll vertical = mois collés ; scroll horizontal = libellé collé.
      </p>
    </div>
  );
}

function pctTva(t: number): string {
  if (Math.abs(t) < 0.0001) return "0 %";
  return `${Math.round(t * 100)} %`;
}

function FrBadge({ kind }: { kind: "F" | "R" }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded px-1 text-[10px] font-bold tracking-wide text-white",
        kind === "F" ? "bg-sky-700" : "bg-emerald-700",
      )}
      title={kind === "F" ? "Prévu" : "Réalisé"}
    >
      {kind}
    </span>
  );
}

function FragmentHeader({ stickyTopClass }: { stickyTopClass: string }) {
  return (
    <>
      <th
        className={cn(stickyTopClass, "w-14 border-l border-sky-900/40 bg-sky-700")}
        title="Prévu"
      >
        F<span className="mt-0.5 block text-[8px] font-semibold uppercase opacity-90">Prévu</span>
      </th>
      <th
        className={cn(stickyTopClass, "w-14 border-l border-emerald-900/30 bg-emerald-700")}
        title="Réalisé"
      >
        R<span className="mt-0.5 block text-[8px] font-semibold uppercase opacity-90">Réel</span>
      </th>
    </>
  );
}

function FrCells({
  f,
  r,
  onF,
  onR,
  tone,
}: {
  f: number;
  r: number;
  onF?: () => void;
  onR?: () => void;
  tone?: "warn";
}) {
  const render = (kind: "F" | "R", raw: number, onClick?: () => void, borderL?: boolean) => {
    const content = euroCell(raw, { muteZero: true });
    const hasValue = content !== "";
    // Cases F toujours cliquables (détail + ajout) ; R seulement s'il y a du réalisé.
    const clickable = Boolean(onClick && (kind === "F" || hasValue));
    return (
      <td
        className={cn(
          "whitespace-nowrap px-1.5 py-1 text-right",
          borderL && "border-l border-border/40",
          kind === "F" && "bg-sky-50/80 dark:bg-sky-950/20",
          kind === "R" && "bg-emerald-50/80 dark:bg-emerald-950/20",
          tone === "warn" && "text-warning",
          clickable && "cursor-pointer hover:underline",
        )}
      >
        {clickable ? (
          <button type="button" className="w-full min-h-[1.25rem] text-right" onClick={onClick}>
            {hasValue ? content : <span className="text-muted-foreground/35">·</span>}
          </button>
        ) : (
          content
        )}
      </td>
    );
  };
  return (
    <>
      {render("F", f, onF, true)}
      {render("R", r, onR)}
    </>
  );
}
