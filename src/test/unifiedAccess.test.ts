import { describe, expect, it } from "vitest";
import {
  commerceRolesWith,
  financeGrantsWith,
  mergeAccounts,
  uniformLevel,
} from "@/lib/unifiedAccess";
import type { CommerceAccount } from "@/hooks/useCommerceAccounts";
import type { DafAllowedEmail } from "@/finance/lib/dafAccess";
import { emptyModuleGrants } from "@/finance/lib/dafModules";

const commerce: CommerceAccount[] = [
  {
    email: "A.Martin@meselec.fr",
    user_id: "u1",
    prenom: "Alice",
    nom: "Martin",
    telephone: null,
    allowed_at: "2026-01-01",
    last_sign_in_at: null,
    has_auth_user: true,
    module_roles: { appels_offres: "editor", admin: "viewer", strategie: "editor" },
  },
];
const finance: DafAllowedEmail[] = [
  {
    email: "a.martin@meselec.fr",
    createdAt: null,
    isAdmin: false,
    modules: { ...emptyModuleGrants("none"), tresorerie: "reader" },
  },
  { email: "b@meselec.fr", createdAt: null, isAdmin: true, modules: emptyModuleGrants("editor") },
];

describe("administration unifiée", () => {
  it("fusionne les deux listes par email, sans tenir compte de la casse", () => {
    const people = mergeAccounts(commerce, finance);
    expect(people).toHaveLength(2);
    const alice = people.find((p) => p.email === "a.martin@meselec.fr");
    expect(alice?.name).toBe("Alice Martin");
    expect(alice?.commerce?.levels.appels_offres).toBe("editor");
    expect(alice?.commerce?.levels.ce).toBe("none");
    expect(alice?.finance?.levels.tresorerie).toBe("reader");
    // Stratégie a son propre droit, distinct de Commerce « admin » (lecteur ici).
    expect(alice?.strategie).toBe("editor");
    expect(alice?.commerce?.levels.admin).toBe("reader");
    expect(people.find((p) => p.email === "b@meselec.fr")?.commerce).toBeNull();
  });

  it("garde les modules commerce non affichés quand on modifie un sous-module", () => {
    const [alice] = mergeAccounts(commerce, []);
    const roles = commerceRolesWith(alice!, { ce: "reader" });
    expect(roles["ce"]).toBe("viewer");
    expect(roles["appels_offres"]).toBe("editor");
    expect(roles["catalogues"]).toBe("rien");
    expect(roles["strategie"]).toBe("editor");
  });

  it("complète les droits finance d'une personne absente de la liste DAF", () => {
    const [alice] = mergeAccounts(commerce, []);
    expect(financeGrantsWith(alice!, { postes: "editor" })).toEqual({
      ...emptyModuleGrants("none"),
      postes: "editor",
    });
  });

  it("résume un module : niveau commun ou mixte", () => {
    expect(uniformLevel(["reader", "reader"])).toBe("reader");
    expect(uniformLevel(["reader", "editor"])).toBeNull();
  });
});
