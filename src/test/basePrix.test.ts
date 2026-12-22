import { describe, expect, it } from "vitest";
import {
  correspond,
  exporterCsv,
  margePct,
  motsRecherche,
  normaliserTexte,
  normaliserUnite,
  prixComparables,
  regrouperArticles,
  statistiques,
  type PrixPoste,
} from "@/lib/basePrix";

function poste(p: Partial<PrixPoste>): PrixPoste {
  return {
    id: "x",
    source_id: "s1",
    numero: null,
    section: null,
    designation: "",
    unite: "u",
    quantite: null,
    pu_ht: null,
    montant_ht: null,
    famille: null,
    fourniture_ht: null,
    heures_mo: null,
    mo_ht: null,
    materiel_ht: null,
    sous_traitance_ht: null,
    marge_nette_ht: null,
    fournisseur: null,
    sous_traitant: null,
    fichier: null,
    feuille: null,
    article_id: null,
    article_variante: null,
    fournisseur_id: null,
    fournisseur_nom: null,
    ...p,
  };
}

describe("basePrix", () => {
  it("normalise accents, ligatures et ponctuation", () => {
    expect(normaliserTexte("Mise en œuvre d'enrobé 0/6")).toBe("mise en oeuvre d enrobe 0 6");
    expect(
      correspond(normaliserTexte("Massif pour candélabre 8m"), motsRecherche("CANDELABRE massif")),
    ).toBe(true);
  });

  it("harmonise les unités", () => {
    expect(normaliserUnite("ML")).toBe("ml");
    expect(normaliserUnite("m2")).toBe("m²");
    expect(normaliserUnite("Ft")).toBe("forfait");
    expect(normaliserUnite(null)).toBe("—");
  });

  it("calcule médiane et quartiles", () => {
    const s = statistiques([10, 20, 30, 40, NaN]);
    expect(s?.n).toBe(4);
    expect(s?.mediane).toBe(25);
    expect(s?.q1).toBe(17.5);
    expect(s?.min).toBe(10);
  });

  it("regroupe par libellé et unité", () => {
    const a = regrouperArticles([
      poste({ id: "1", designation: "Lanterne LED", unite: "U", pu_ht: 400 }),
      poste({ id: "2", source_id: "s2", designation: "lanterne led", unite: "u", pu_ht: 500 }),
      poste({ id: "3", designation: "Lanterne LED", unite: "forfait", pu_ht: 900 }),
    ]);
    expect(a).toHaveLength(2);
    const u = a.find((x) => x.unite === "u");
    expect(u?.nbSources).toBe(2);
    expect(u?.stats?.mediane).toBe(450);
  });

  it("trouve les libellés proches de même unité", () => {
    const ref = poste({
      id: "r",
      designation: "Fourniture et pose de câble U1000 R2V 4x16",
      unite: "ml",
    });
    const r = prixComparables(
      ref,
      [
        ref,
        poste({ id: "a", designation: "Pose de câble U1000 R2V 4x16 mm²", unite: "ml" }),
        poste({ id: "b", designation: "Pose de câble U1000 R2V 4x16", unite: "u" }),
        poste({ id: "c", designation: "Massif béton", unite: "ml" }),
      ],
      new Set(["r"]),
    );
    expect(r.map((x) => x.poste.id)).toEqual(["a"]);
  });

  it("marge en % et export CSV", () => {
    expect(margePct(poste({ pu_ht: 200, marge_nette_ht: 10 }))).toBe(5);
    const csv = exporterCsv([poste({ designation: 'Câble "R2V"; 4x16', pu_ht: 12.5 })], new Map());
    expect(csv).toContain('"Câble ""R2V""; 4x16"');
    expect(csv).toContain("12,5");
  });
});

describe("référentiel", () => {
  it("normalise les variantes", async () => {
    const { normaliserVariante } = await import("@/lib/basePrix");
    expect(normaliserVariante("5,00 m")).toBe("5 m");
    expect(normaliserVariante("2,50 m")).toBe("2,5 m");
    expect(normaliserVariante("4x16 mm²")).toBe("4x16 mm²");
    expect(normaliserVariante("12x2,5 mm²")).toBe("12x2,5 mm²");
  });

  it("synthétise par article et par variante", async () => {
    const { syntheseReferentiel } = await import("@/lib/basePrix");
    const ref = {
      id: "a1",
      code: "res-cable",
      libelle: "Câble",
      activite: "ep",
      famille: "reseaux",
      unite: "ml",
      variante: "section",
      priorite: 50,
    };
    const base = { designation: "câble", unite: "ml", article_id: "a1" };
    const s = syntheseReferentiel(
      [
        poste({ ...base, id: "1", pu_ht: 10, article_variante: "4x16 mm²" }),
        poste({ ...base, id: "2", source_id: "s2", pu_ht: 20, article_variante: "4x16 mm²" }),
        poste({ ...base, id: "3", pu_ht: 5, article_variante: "4x6 mm²" }),
        poste({ ...base, id: "4", pu_ht: 99, unite: "u" }),
        poste({ id: "5", designation: "autre", pu_ht: 1 }),
      ],
      [ref],
    );
    expect(s).toHaveLength(1);
    expect(s[0]?.uniteMaj).toBe("ml");
    expect(s[0]?.stats?.n).toBe(3);
    expect(s[0]?.variantes.map((v) => v.variante)).toEqual(["4x6 mm²", "4x16 mm²"]);
    expect(s[0]?.variantes[1]?.stats?.mediane).toBe(15);
  });
});

describe("fournisseurs", () => {
  it("coefficient de vente et synthèse par fournisseur", async () => {
    const { coefVente, syntheseFournisseurs } = await import("@/lib/basePrix");
    expect(coefVente(poste({ pu_ht: 140, fourniture_ht: 100 }))).toBeCloseTo(1.4);
    expect(coefVente(poste({ pu_ht: 140 }))).toBeNull();
    const f = { id: "f1", nom: "Valmont", type_fournisseur: "fabricant", specialites: [] };
    const s = syntheseFournisseurs(
      [
        poste({
          id: "1",
          fournisseur_id: "f1",
          designation: "Mât 6 m",
          pu_ht: 600,
          fourniture_ht: 400,
        }),
        poste({
          id: "2",
          fournisseur_id: "f1",
          designation: "mât 6 m",
          pu_ht: 700,
          fourniture_ht: 500,
        }),
        poste({ id: "3", designation: "autre", pu_ht: 1 }),
      ],
      [f],
      new Map(),
    );
    expect(s).toHaveLength(1);
    expect(s[0]?.articles).toHaveLength(1);
    expect(s[0]?.articles[0]?.achat?.mediane).toBe(450);
    expect(s[0]?.coef?.n).toBe(2);
  });
});
