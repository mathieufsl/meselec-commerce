import { describe, it } from "vitest";

/**
 * Tests du moteur de trésorerie Finance (repris de meselec-finance/tests/treso).
 * Chaque fichier *.cases.ts exporte `tests` (nom → fonction qui lève en cas d'échec)
 * ou fait ses assertions au chargement.
 */
const modules = import.meta.glob<{ tests?: Record<string, () => unknown> }>(
  "../finance/test/*.cases.ts",
  { eager: true },
);

for (const [path, mod] of Object.entries(modules)) {
  const file = path.split("/").pop() ?? path;
  describe(`finance/${file}`, () => {
    const cases = Object.entries(mod.tests ?? {});
    // Certains fichiers n'ont que des assertions au chargement : l'import a déjà réussi.
    if (cases.length === 0) it("assertions au chargement", () => {});
    for (const [name, fn] of cases) {
      it(name, async () => {
        await fn();
      });
    }
  });
}
