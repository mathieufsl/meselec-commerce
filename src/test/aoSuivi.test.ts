import { describe, expect, it } from "vitest";
import {
  chiffreurAAttribuer,
  formatDateLimite,
  formatHeureLimite,
  sharepointFolderName,
} from "@/lib/aoSuivi";

describe("aoSuivi", () => {
  it("formate la date limite avec le jour, comme dans le récap Excel", () => {
    expect(formatDateLimite("2026-12-14")).toBe("Lun. 14/12/2026");
    expect(formatDateLimite("2026-12-17")).toBe("Jeu. 17/12/2026");
    expect(formatDateLimite(null)).toBe("");
  });

  it("formate l'heure limite", () => {
    expect(formatHeureLimite("12:00:00")).toBe("12h00");
    expect(formatHeureLimite("9:30")).toBe("09h30");
    expect(formatHeureLimite(null)).toBe("");
  });

  it("tire le nom du dossier de l'URL SharePoint", () => {
    expect(
      sharepointFolderName(
        "https://x.sharepoint.com/sites/AO/Documents/3_En%20cours/CHEVREUSE_VRD",
      ),
    ).toBe("CHEVREUSE_VRD");
    expect(
      sharepointFolderName(
        "https://x.sharepoint.com/sites/AO/Documents/Forms/AllItems.aspx?id=%2Fsites%2FAO%2FDocuments%2FBezons_VRD_EP",
      ),
    ).toBe("Bezons_VRD_EP");
    expect(sharepointFolderName(null)).toBeNull();
  });

  it("signale un chiffreur à attribuer sur un AO actif", () => {
    expect(chiffreurAAttribuer({ chiffreur: null, statut: "en_cours" })).toBe(true);
    expect(chiffreurAAttribuer({ chiffreur: "Demba ?", statut: "en_cours" })).toBe(true);
    expect(chiffreurAAttribuer({ chiffreur: "À attribuer", statut: "analyse" })).toBe(true);
    expect(chiffreurAAttribuer({ chiffreur: "Mokhtari", statut: "en_cours" })).toBe(false);
    expect(chiffreurAAttribuer({ chiffreur: null, statut: "perdu" })).toBe(false);
  });
});

import { applyAoSuiviView, aoSuiviOptions } from "@/lib/aoSuiviFilters";
import type { AppelOffre } from "@/lib/commerceTypes";

function ao(p: Partial<AppelOffre>): AppelOffre {
  return {
    id: p.reference ?? "x",
    reference: "R",
    titre: "T",
    statut: "en_cours",
    date_limite_depot: null,
    montant_estime: null,
    ...p,
  } as AppelOffre;
}

describe("aoSuiviFilters", () => {
  const rows = [
    ao({
      reference: "A",
      chiffreur: "Mokhtari",
      date_limite_depot: "2026-12-17",
      visite_statut: "obligatoire",
    }),
    ao({ reference: "B", chiffreur: "Mariem", date_limite_depot: "2026-12-14" }),
    ao({ reference: "C", chiffreur: null, date_limite_depot: null }),
  ];

  it("filtre sur les valeurs cochées d'une colonne", () => {
    expect(
      applyAoSuiviView(rows, { chiffreur: ["Mokhtari"] }, null).map((r) => r.reference),
    ).toEqual(["A"]);
    expect(
      applyAoSuiviView(rows, { visite: ["Obligatoire"] }, null).map((r) => r.reference),
    ).toEqual(["A"]);
  });

  it("trie, les cellules vides toujours en bas", () => {
    expect(applyAoSuiviView(rows, {}, { key: "date", dir: "asc" }).map((r) => r.reference)).toEqual(
      ["B", "A", "C"],
    );
    expect(
      applyAoSuiviView(rows, {}, { key: "date", dir: "desc" }).map((r) => r.reference),
    ).toEqual(["A", "B", "C"]);
  });

  it("propose les valeurs avec leur nombre, selon les filtres des autres colonnes", () => {
    const opts = aoSuiviOptions(rows, { visite: ["Obligatoire"] }, "chiffreur");
    expect(opts).toEqual([{ value: "Mokhtari", count: 1 }]);
    expect(aoSuiviOptions(rows, {}, "chiffreur").map((o) => o.value)).toContain("(À attribuer)");
  });
});

import { aoEcheance, extractContacts } from "@/lib/aoSuivi";

describe("fiche mobile", () => {
  it("repère téléphones et e-mails dans la note de visite", () => {
    expect(
      extractContacts("OBLIGATOIRE – RDV Voirie 01 46 92 92 49 / voirie@mairie-puteaux.fr,"),
    ).toEqual({ phones: ["01 46 92 92 49"], emails: ["voirie@mairie-puteaux.fr"] });
    expect(extractContacts(null)).toEqual({ phones: [], emails: [] });
  });

  it("donne l'échéance avec l'heure", () => {
    const e = aoEcheance({
      date_limite_depot: "2026-12-17",
      heure_limite_depot: "12:00:00",
      statut: "depose",
    });
    expect(e.label).toBe("jeu. 17/12 · 12h00");
    expect(e.countdown).toBeNull();
  });
});

describe("aoOrdreParDefaut", () => {
  it("met d'abord les AO ouverts à rendre, puis sans date, puis passés et clos", async () => {
    const { aoOrdreParDefaut } = await import("@/lib/aoSuiviFilters");
    const mk = (reference: string, statut: string, date: string | null) =>
      ({ id: reference, reference, statut, date_limite_depot: date }) as never;
    const out = aoOrdreParDefaut(
      [
        mk("passe", "en_cours", "2026-12-01"),
        mk("loin", "analyse", "2027-01-10"),
        mk("clos", "perdu", "2026-12-30"),
        mk("sansdate", "non_traite", null),
        mk("demain", "en_cours", "2026-12-21"),
      ],
      new Date("2026-12-20T10:00:00Z"),
    );
    expect(out.map((a: { reference: string }) => a.reference)).toEqual([
      "demain",
      "loin",
      "sansdate",
      "passe",
      "clos",
    ]);
  });
});
