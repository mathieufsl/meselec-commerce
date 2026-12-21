import { uid } from "@/finance/lib/format";
import {
  CATEGORY_BY_ID,
  STATUT_LABEL,
  type TresoFlux,
  type TresoFluxManuel,
} from "@/finance/lib/treso/types";

/* ---------------- Lecture CSV ---------------- */

function detectDelimiter(firstLine: string): string {
  const counts = [";", ",", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![0];
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const delim = detectDelimiter(clean.split(/\r?\n/)[0] ?? "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}

function parseAmount(raw: string | undefined): number | null {
  if (raw == null) return null;
  let s = raw.replace(/[\s\u00a0€]/g, "");
  if (!s) return null;
  if (/^\(.*\)$/.test(s)) s = `-${s.slice(1, -1)}`;
  if (s.includes(",") && s.includes(".")) {
    s =
      s.lastIndexOf(",") > s.lastIndexOf(".")
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  }
  return null;
}

function findCol(headers: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = headers.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

export type CsvImportResult = {
  flux: TresoFluxManuel[];
  ignored: number;
  format: "releve" | "pennylane";
};

/**
 * Import d'un relevé bancaire (date / libellé / montant ou débit-crédit)
 * ou d'un export Pennylane de factures (client ou fournisseur, échéance, TTC / HT).
 */
export function importFluxCsv(text: string, societeCode: string, today: string): CsvImportResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { flux: [], ignored: 0, format: "releve" };
  const headers = rows[0]!.map(norm);
  const iEcheance = findCol(headers, [/echeance|deadline|due/]);
  const iDate = findCol(headers, [
    /^date$/,
    /date (de )?(l'?operation|operation|facture|comptable)/,
    /date/,
  ]);
  const iClient = findCol(headers, [/^client|customer/]);
  const iFournisseur = findCol(headers, [/fournisseur|supplier/]);
  const iLabel = findCol(headers, [/libelle|label|description|intitule|tiers|thirdparty|objet/]);
  const iNumero = findCol(headers, [/numero|n° ?facture|invoice.?number/]);
  const iReste = findCol(headers, [/reste|restant|remaining/]);
  const iTtc = findCol(headers, [/ttc|montant total|^total$/]);
  const iHt = findCol(headers, [/\bht\b|hors taxe|before.?tax/]);
  const iMontant = findCol(headers, [/^montant$|^amount$|^montant \(eur\)|^valeur/]);
  const iDebit = findCol(headers, [/debit/]);
  const iCredit = findCol(headers, [/credit/]);
  const iChantier = findCol(headers, [/chantier|affaire|projet|analytique/]);
  const pennylane = iEcheance >= 0 || iClient >= 0 || iFournisseur >= 0;

  const flux: TresoFluxManuel[] = [];
  let ignored = 0;
  for (const r of rows.slice(1)) {
    const date =
      parseDate(r[pennylane && iEcheance >= 0 ? iEcheance : iDate]) ?? parseDate(r[iDate]);
    let amount: number | null = null;
    if (pennylane)
      amount = parseAmount(r[iReste]) ?? parseAmount(r[iTtc]) ?? parseAmount(r[iMontant]);
    else if (iMontant >= 0) amount = parseAmount(r[iMontant]);
    else if (iDebit >= 0 || iCredit >= 0) {
      const d = parseAmount(r[iDebit]) ?? 0;
      const c = parseAmount(r[iCredit]) ?? 0;
      amount = c - Math.abs(d);
    } else amount = parseAmount(r[iTtc]);
    if (!date || amount == null || amount === 0) {
      ignored++;
      continue;
    }
    let sens: "entree" | "sortie" = amount > 0 ? "entree" : "sortie";
    if (pennylane && iFournisseur >= 0 && r[iFournisseur]?.trim()) sens = "sortie";
    else if (pennylane && iClient >= 0 && r[iClient]?.trim()) sens = "entree";
    const ttc = Math.abs(amount);
    const ht = parseAmount(r[iHt]);
    const tauxTva = ht && ht > 0 && ttc > ht ? Math.round((ttc / ht - 1) * 1000) / 1000 : 0;
    const tiers = (r[iClient] || r[iFournisseur] || "").trim();
    const label = [tiers, r[iLabel]?.trim(), r[iNumero]?.trim()].filter(Boolean).join(" · ");
    flux.push({
      id: uid(),
      societeCode,
      sens,
      categorie: sens === "entree" ? "prive" : "fournisseurs",
      libelle: label || "Import CSV",
      montantHt: tauxTva ? Math.abs(ht!) : ttc,
      tauxTva,
      date,
      recurrence: "ponctuel",
      statut: date < today ? "realise" : "certain",
      chantier: iChantier >= 0 ? r[iChantier]?.trim() || undefined : undefined,
    });
  }
  return { flux, ignored, format: pennylane ? "pennylane" : "releve" };
}

/* ---------------- Export ---------------- */

const EXPORT_HEADERS = [
  "Date",
  "Sens",
  "Catégorie",
  "Libellé",
  "Entité",
  "Statut",
  "Montant HT",
  "TVA",
  "Montant TTC",
  "Chantier",
  "Affacturé",
  "Source",
];

function exportRows(flux: TresoFlux[]) {
  return [...flux]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((f) => [
      f.date,
      f.sens === "entree" ? "Entrée" : "Sortie",
      CATEGORY_BY_ID[f.categorie]?.label ?? f.categorie,
      f.libelle,
      f.societeCode,
      STATUT_LABEL[f.statut],
      Math.round(f.montantHt * 100) / 100,
      Math.round(f.tva * 100) / 100,
      Math.round((f.sens === "entree" ? 1 : -1) * f.montant * 100) / 100,
      f.chantier ?? "",
      f.affacture ? "oui" : "",
      f.source,
    ]);
}

function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvCell(v: string | number) {
  const raw = typeof v === "number" ? String(v).replace(".", ",") : v;
  return /[";\n\r]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export function exportFluxCsv(flux: TresoFlux[], scenario: string) {
  const lines = [EXPORT_HEADERS, ...exportRows(flux)].map((r) => r.map(csvCell).join(";"));
  download(
    `gestion-treso-${scenario}-${new Date().toISOString().slice(0, 10)}.csv`,
    new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }),
  );
}

function xmlEscape(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Classeur Excel (SpreadsheetML) : onglet Flux + onglet Solde quotidien. */
export function exportFluxExcel(
  flux: TresoFlux[],
  days: Array<{ date: string; solde: number; encours: number }>,
  scenario: string,
) {
  const cell = (v: string | number) =>
    typeof v === "number"
      ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>`
      : `<Cell><Data ss:Type="String">${xmlEscape(v)}</Data></Cell>`;
  const sheet = (name: string, rows: Array<Array<string | number>>) =>
    `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows
      .map((r, i) => `<Row${i === 0 ? ' ss:StyleID="h"' : ""}>${r.map(cell).join("")}</Row>`)
      .join("")}</Table></Worksheet>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>
${sheet("Flux", [EXPORT_HEADERS, ...exportRows(flux)])}
${sheet("Solde quotidien", [
  ["Date", "Solde", "Encours affacturage"],
  ...days.map((d) => [d.date, Math.round(d.solde * 100) / 100, Math.round(d.encours * 100) / 100]),
])}
</Workbook>`;
  download(
    `gestion-treso-${scenario}-${new Date().toISOString().slice(0, 10)}.xls`,
    new Blob([xml], { type: "application/vnd.ms-excel" }),
  );
}

/** Export des encaissements d'une période (même périmètre que Stats période). */
export function exportEncaissementsExcel(
  flux: TresoFlux[],
  debut: string,
  fin: string,
) {
  const entrees = [...flux]
    .filter((f) => f.sens === "entree" && f.date >= debut && f.date <= fin && f.montant > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || b.montant - a.montant);
  const headers = [
    "Date",
    "Catégorie",
    "Libellé",
    "Tiers",
    "Entité",
    "Statut",
    "Montant HT",
    "TVA",
    "Montant TTC",
    "Chantier",
    "Affacturé",
    "N°",
    "Source",
    "Date facture",
    "Échéance",
  ];
  const rows = entrees.map((f) => [
    f.date,
    CATEGORY_BY_ID[f.categorie]?.label ?? f.categorie,
    f.libelle,
    f.tiers ?? "",
    f.societeCode,
    STATUT_LABEL[f.statut],
    Math.round(f.montantHt * 100) / 100,
    Math.round(f.tva * 100) / 100,
    Math.round(f.montant * 100) / 100,
    f.chantier ?? "",
    f.affacture ? "oui" : "",
    f.numero ?? "",
    f.source,
    f.dateFacture ?? "",
    f.echeance ?? "",
  ]);
  const total = entrees.reduce((s, f) => s + f.montant, 0);
  const byCat = new Map<string, { n: number; ttc: number }>();
  const byMonth = new Map<string, { n: number; ttc: number }>();
  for (const f of entrees) {
    const cat = CATEGORY_BY_ID[f.categorie]?.label ?? f.categorie;
    const c = byCat.get(cat) ?? { n: 0, ttc: 0 };
    c.n += 1;
    c.ttc += f.montant;
    byCat.set(cat, c);
    const mk = f.date.slice(0, 7);
    const m = byMonth.get(mk) ?? { n: 0, ttc: 0 };
    m.n += 1;
    m.ttc += f.montant;
    byMonth.set(mk, m);
  }
  const cell = (v: string | number) =>
    typeof v === "number"
      ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>`
      : `<Cell><Data ss:Type="String">${xmlEscape(v)}</Data></Cell>`;
  const sheet = (name: string, data: Array<Array<string | number>>) =>
    `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${data
      .map((r, i) => `<Row${i === 0 ? ' ss:StyleID="h"' : ""}>${r.map(cell).join("")}</Row>`)
      .join("")}</Table></Worksheet>`;
  const synth: Array<Array<string | number>> = [
    ["Période", `${debut} → ${fin}`],
    ["Nb encaissements", entrees.length],
    ["Total TTC", Math.round(total * 100) / 100],
    [],
    ["Mois", "Nb", "Total TTC"],
    ...[...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mk, v]) => [mk, v.n, Math.round(v.ttc * 100) / 100]),
    [],
    ["Catégorie", "Nb", "Total TTC"],
    ...[...byCat.entries()]
      .sort((a, b) => b[1].ttc - a[1].ttc)
      .map(([cat, v]) => [cat, v.n, Math.round(v.ttc * 100) / 100]),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>
${sheet("Encaissements", [headers, ...rows])}
${sheet("Synthèse", synth)}
</Workbook>`;
  download(
    `encaissements-${debut}_${fin}.xls`,
    new Blob([xml], { type: "application/vnd.ms-excel" }),
  );
  return { count: entrees.length, total };
}
