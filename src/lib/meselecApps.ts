export type MeselecAppId = "suivi" | "commerce" | "finance" | "renovation";

export type MeselecApp = {
  id: MeselecAppId;
  label: string;
  shortLabel: string;
  href: string;
  /** Module de cette appli (lien interne) ou appli séparée (lien externe). */
  internal: boolean;
};

function envUrl(key: string, fallback: string): string {
  const raw = import.meta.env[key] as string | undefined;
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/\/$/, "");
}

/** Module courant d'après l'URL (Commerce et Finance vivent dans cette appli). */
export function currentMeselecAppId(pathname: string): MeselecAppId | null {
  if (pathname === "/commerce" || pathname.startsWith("/commerce/")) return "commerce";
  if (pathname === "/finance" || pathname.startsWith("/finance/")) return "finance";
  return null;
}

export function getMeselecApps(): MeselecApp[] {
  return [
    {
      id: "suivi",
      label: "Meselec Suivi",
      shortLabel: "Suivi",
      href: envUrl("VITE_SUIVI_APP_URL", "http://localhost:8080"),
      internal: false,
    },
    { id: "commerce", label: "Commerce", shortLabel: "Com", href: "/commerce", internal: true },
    { id: "finance", label: "Finance", shortLabel: "Fin", href: "/finance", internal: true },
    {
      id: "renovation",
      label: "RMSRenov",
      shortLabel: "Renov",
      href: envUrl("VITE_RENOVATION_APP_URL", "http://localhost:8083"),
      internal: false,
    },
  ];
}
