import type { TresoContext } from "@/finance/lib/treso/engine";
import type { PartRepartition, TresoFlux } from "@/finance/lib/treso/types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Flux payés en plusieurs fois : chaque flux réparti devient une ligne par part.
 * Les montants saisis sont rapportés au montant du flux (si le reste dû a changé
 * depuis, chaque part garde sa proportion) ; la dernière part absorbe l'arrondi.
 */
export function appliquerRepartitions(
  flux: TresoFlux[],
  repartitions: Record<string, PartRepartition[]> | undefined,
  ctx: TresoContext,
): TresoFlux[] {
  if (!repartitions || !Object.keys(repartitions).length) return flux;
  const out: TresoFlux[] = [];
  for (const f of flux) {
    const parts = repartitions[f.editId];
    const total = parts?.reduce((s, p) => s + p.montant, 0) ?? 0;
    if (!parts || parts.length < 2 || !(total > 0) || f.source === "banque") {
      out.push(f);
      continue;
    }
    const ratio = f.montant / total;
    let reste = f.montant;
    parts.forEach((p, k) => {
      const montant = k === parts.length - 1 ? round2(reste) : round2(p.montant * ratio);
      reste -= montant;
      const date = f.draggable && p.date < ctx.today ? ctx.today : p.date;
      if (date > ctx.end || !(montant > 0.005)) return;
      out.push({
        ...f,
        id: `${f.id}~${k + 1}`,
        libelle: `${f.libelle} (${k + 1}/${parts.length})`,
        montant,
        montantHt: round2(f.montantHt * (montant / f.montant)),
        tva: round2(f.tva * (montant / f.montant)),
        date,
        repartition: { index: k + 1, nb: parts.length },
        ajuste: true,
      });
    });
  }
  return out;
}

/** Proposition par défaut : moitié fin du mois en cours, moitié fin du mois suivant. */
export function repartitionParDefaut(montant: number, today: string): PartRepartition[] {
  const finMois = (iso: string, plus: number) => {
    const [y, m] = iso.split("-").map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m - 1 + plus + 1, 0));
    return d.toISOString().slice(0, 10);
  };
  const moitie = round2(montant / 2);
  return [
    { date: finMois(today, 0), montant: moitie },
    { date: finMois(today, 1), montant: round2(montant - moitie) },
  ];
}
