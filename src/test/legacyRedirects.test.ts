import { describe, expect, it } from "vitest";
import { legacyRedirectHref, legacyRedirectTarget } from "@/lib/legacyRedirects";

describe("legacyRedirects", () => {
  it("envoie les anciennes pages RMSCom sous /commerce", () => {
    expect(legacyRedirectTarget("/veille")).toBe("/commerce/veille");
    expect(legacyRedirectTarget("/appels-offres/abc")).toBe("/commerce/appels-offres/abc");
    expect(legacyRedirectTarget("/ce")).toBe("/commerce/ce");
  });

  it("envoie les anciennes pages RMSFin sous /finance", () => {
    expect(legacyRedirectTarget("/tresorerie")).toBe("/finance/tresorerie");
    expect(legacyRedirectTarget("/postes/clients")).toBe("/finance/postes/clients");
    expect(legacyRedirectTarget("/reglages")).toBe("/finance/reglages");
  });

  it("ne touche pas aux pages communes ni aux préfixes voisins", () => {
    expect(legacyRedirectTarget("/")).toBeNull();
    expect(legacyRedirectTarget("/login")).toBeNull();
    expect(legacyRedirectTarget("/admin")).toBeNull();
    expect(legacyRedirectTarget("/commerce/veille")).toBeNull();
    expect(legacyRedirectTarget("/finance/tresorerie")).toBeNull();
    expect(legacyRedirectTarget("/certificats")).toBeNull();
    expect(legacyRedirectTarget("/api/public/cron/veille-daily")).toBeNull();
  });

  it("garde la recherche et l'ancre", () => {
    expect(legacyRedirectHref("/veille", "?tab=a", "x")).toBe("/commerce/veille?tab=a#x");
    expect(legacyRedirectHref("/veille", "tab=a")).toBe("/commerce/veille?tab=a");
  });
});
