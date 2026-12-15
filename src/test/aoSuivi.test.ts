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
