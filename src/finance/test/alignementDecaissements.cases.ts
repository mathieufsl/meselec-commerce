import {
  ACHATS_SOCLE_601_HT,
  TRESO_ALIGNEMENT_DECAISSEMENTS,
  TRESO_ALIGNEMENT_SUPPRIMER_IDS,
} from "@/finance/data/tresoAlignementDecaissements";
import { assert } from "./assert";

assert(ACHATS_SOCLE_601_HT === 12_000, "socle 601 HT = 12 k€");

const nov601 = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.endsWith("601000000:2026-11"));
const dec601 = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.endsWith("601000000:2026-12"));
assert(nov601?.montantHt === 12_000 && dec601?.montantHt === 12_000, "601 nov+déc = 12 k HT");
assert(nov601?.statut === "hypothese" && dec601?.statut === "hypothese", "601 reste enveloppe");

const cashIds = [
  "elexiyom",
  ":rms:",
  ":ndf:",
  "boulben:2026-12",
  "apporteur:colombes",
  "apporteur:rex",
] as const;
for (const part of cashIds) {
  const m = TRESO_ALIGNEMENT_DECAISSEMENTS.find((x) => x.id.includes(part));
  assert(m, `présent: ${part}`);
  assert(m!.statut === "certain", `${part} doit être certain (hors enveloppe DA)`);
}

assert(!TRESO_ALIGNEMENT_DECAISSEMENTS.some((m) => m.id.includes("illumination")), "pas d'illum");
assert(
  TRESO_ALIGNEMENT_SUPPRIMER_IDS.includes("align:MESELEC:illumination:2026-12"),
  "illum purge",
);
assert(
  TRESO_ALIGNEMENT_SUPPRIMER_IDS.includes("align:MESELEC:cca:boultam:2026-12"),
  "pas de double C/C",
);
assert(!TRESO_ALIGNEMENT_DECAISSEMENTS.some((m) => m.id.includes("cca:boultam")), "C/C hors seed");

const elex = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.includes("elexiyom"));
const rms = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.includes(":rms:"));
const ndf = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.includes(":ndf:"));
const boulben = TRESO_ALIGNEMENT_DECAISSEMENTS.find(
  (m) => m.id.includes("boulben:2026-12") && m.categorie === "sous_traitants",
);
const apport = TRESO_ALIGNEMENT_DECAISSEMENTS.find((m) => m.id.includes("apporteur:colombes"));
assert(elex?.montantHt === 50_000, "Elexiyom 50 k");
assert(rms?.montantHt === 50_000, "RMS 50 k");
assert(ndf?.montantHt === 7_600, "NDF 7,6 k");
assert(boulben?.montantHt === 6_900, "Boulben 6,9 k");
assert(apport?.montantHt === 39_600, "Apporteur Colombes 39,6 k");

const salExt = TRESO_ALIGNEMENT_DECAISSEMENTS.filter((m) => m.id.includes("sal-ext"));
assert(salExt.length === 5, "5 salaires externes");
assert(
  salExt.every((m) => m.statut === "certain"),
  "sal. ext. certain",
);

console.log("ok   alignementDecaissements");
