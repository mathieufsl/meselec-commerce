import type { ClientInvoice, DafStore } from "@/finance/lib/dafTypes";

export type ChantierRow = {
  key: string;
  code: string;
  label: string;
  client: string;
  invoiceCount: number;
  caFactureHt: number;
  caFactureTtc: number;
  /** CA projeté du mois (HT), rattaché depuis le snapshot Suivi si dispo. */
  caProjeteMoisHt: number;
  impayeTtc: number;
  encaisseTtc: number;
  enRetardTtc: number;
  aVenirTtc: number;
};

function invoiceHt(inv: ClientInvoice): number {
  if (inv.amountHt != null && Number.isFinite(inv.amountHt)) return inv.amountHt;
  if (inv.amountTtc != null && inv.amountTva != null) return inv.amountTtc - inv.amountTva;
  if (inv.amountTtc != null) return inv.amountTtc / 1.2;
  return 0;
}

function invoiceTtc(inv: ClientInvoice): number {
  return inv.amountTtc ?? (inv.amountHt != null ? inv.amountHt * 1.2 : 0);
}

function isPaid(inv: ClientInvoice): boolean {
  const s = (inv.status || "").toLowerCase();
  return s === "paye" || s === "paid";
}

function isLate(inv: ClientInvoice): boolean {
  const s = (inv.status || "").toLowerCase();
  return s === "en_retard" || s === "late";
}

function isCancelled(inv: ClientInvoice): boolean {
  const s = (inv.status || inv.statusLabel || "").toLowerCase();
  return s === "cancelled" || s === "canceled" || s === "annule" || s === "annulée";
}

/** Clé d’affaire : n° chantier si présent, sinon client. */
export function chantierKeyFromInvoice(inv: ClientInvoice): {
  key: string;
  code: string;
  label: string;
} {
  const code = (inv.chantierCode || "").trim();
  const name = (inv.chantier || "").trim();
  const client = (inv.client || "Sans client").trim();
  if (code) {
    return {
      key: `c:${code}`,
      code,
      label: name || code,
    };
  }
  return {
    key: `cli:${client.toLowerCase()}`,
    code: "",
    label: client,
  };
}

export function buildChantierRows(store: DafStore): ChantierRow[] {
  const map = new Map<string, ChantierRow>();

  for (const inv of store.clientInvoices) {
    if (isCancelled(inv)) continue;
    const { key, code, label } = chantierKeyFromInvoice(inv);
    const client = (inv.client || "").trim();
    let row = map.get(key);
    if (!row) {
      row = {
        key,
        code,
        label,
        client,
        invoiceCount: 0,
        caFactureHt: 0,
        caFactureTtc: 0,
        caProjeteMoisHt: 0,
        impayeTtc: 0,
        encaisseTtc: 0,
        enRetardTtc: 0,
        aVenirTtc: 0,
      };
      map.set(key, row);
    }

    const ttc = invoiceTtc(inv);
    const ht = invoiceHt(inv);
    row.invoiceCount += 1;
    row.caFactureHt += ht;
    row.caFactureTtc += ttc;
    if (!row.client && client) row.client = client;

    if (isPaid(inv)) {
      row.encaisseTtc += ttc;
    } else {
      row.impayeTtc += ttc;
      if (isLate(inv)) row.enRetardTtc += ttc;
      else row.aVenirTtc += ttc;
    }
  }

  return Array.from(map.values()).sort((a, b) => b.caFactureTtc - a.caFactureTtc);
}

export function chantiersSummary(rows: ChantierRow[]) {
  return {
    count: rows.length,
    caFactureTtc: rows.reduce((s, r) => s + r.caFactureTtc, 0),
    caProjeteMoisHt: rows.reduce((s, r) => s + r.caProjeteMoisHt, 0),
    impayeTtc: rows.reduce((s, r) => s + r.impayeTtc, 0),
    enRetardTtc: rows.reduce((s, r) => s + r.enRetardTtc, 0),
    encaisseTtc: rows.reduce((s, r) => s + r.encaisseTtc, 0),
  };
}

/** Rattache le CA projeté Suivi aux lignes facturées (code affaire, sinon client). */
export function attachCaProjeteToChantiers(
  rows: ChantierRow[],
  projects: Array<{ label: string; client: string; caProjeteMoisHt: number }>,
): ChantierRow[] {
  if (!projects.length) return rows;

  const byCode = new Map<string, number>();
  const byClient = new Map<string, number>();
  for (const p of projects) {
    const code = p.label.trim().toLowerCase();
    if (code) byCode.set(code, (byCode.get(code) ?? 0) + p.caProjeteMoisHt);
    const client = p.client.trim().toLowerCase();
    if (client) byClient.set(client, (byClient.get(client) ?? 0) + p.caProjeteMoisHt);
  }

  return rows.map((r) => {
    let ht = 0;
    const codeKey = r.code.trim().toLowerCase();
    const labelKey = r.label.trim().toLowerCase();
    const clientKey = r.client.trim().toLowerCase();
    if (codeKey && byCode.has(codeKey)) ht = byCode.get(codeKey) ?? 0;
    else if (labelKey && byCode.has(labelKey)) ht = byCode.get(labelKey) ?? 0;
    else if (clientKey && byClient.has(clientKey)) ht = byClient.get(clientKey) ?? 0;
    return ht === r.caProjeteMoisHt ? r : { ...r, caProjeteMoisHt: ht };
  });
}

export function topBottomChantiers(rows: ChantierRow[], n = 5) {
  const byCa = [...rows].sort((a, b) => b.caFactureTtc - a.caFactureTtc);
  const byRetard = [...rows]
    .filter((r) => r.enRetardTtc > 0)
    .sort((a, b) => b.enRetardTtc - a.enRetardTtc);
  return {
    topCa: byCa.slice(0, n),
    bottomCa: [...byCa].reverse().slice(0, n),
    topRetard: byRetard.slice(0, n),
  };
}

/** Série résultat réel vs budget pour la page Situation. */
export function buildResultatSeries(
  planned: Record<string, number>,
  realised: Record<string, number>,
  months: string[],
): Array<{
  monthKey: string;
  reel: number;
  budget: number;
  reelCumul: number;
  budgetCumul: number;
}> {
  let reelCumul = 0;
  let budgetCumul = 0;
  return months.map((monthKey) => {
    const reel = realised[monthKey] ?? 0;
    const budget = planned[monthKey] ?? 0;
    reelCumul += reel;
    budgetCumul += budget;
    return { monthKey, reel, budget, reelCumul, budgetCumul };
  });
}
