/** Libellé + tone pour la date du solde bancaire (KPI trésorerie). */
export function bankBalanceHint(bankRefreshedAt?: string | null): {
  hint: string;
  stale: boolean;
} {
  if (!bankRefreshedAt) {
    return { hint: "non synchronisé", stale: true };
  }
  const refreshed = new Date(bankRefreshedAt);
  if (Number.isNaN(refreshed.getTime())) {
    return { hint: "non synchronisé", stale: true };
  }
  const ageMs = Date.now() - refreshed.getTime();
  const stale = ageMs > 24 * 60 * 60 * 1000;
  return {
    hint: `au ${refreshed.toLocaleDateString("fr-FR")}`,
    stale,
  };
}
