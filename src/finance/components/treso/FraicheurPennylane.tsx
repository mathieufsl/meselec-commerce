import { useEffect, useState } from "react";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePennylaneSyncWithProgress } from "@/finance/hooks/usePennylaneSyncWithProgress";
import type { DafStore } from "@/finance/lib/dafTypes";
import { SYNC_SOURCES, type SyncSource } from "@/finance/lib/syncErpCache";
import { cn } from "@/lib/utils";

const HEURE = 3_600_000;
const JOUR = 24 * HEURE;

const CLE_SOURCES = "treso.sync-sur-mesure";
const SOURCES_PAR_DEFAUT: SyncSource[] = SYNC_SOURCES.map((s) => s.id).filter(
  (id) => id !== "balance",
);

function lireSources(): SyncSource[] {
  try {
    const brut = JSON.parse(window.localStorage.getItem(CLE_SOURCES) ?? "null") as unknown;
    if (Array.isArray(brut)) {
      const ids = new Set<string>(SYNC_SOURCES.map((s) => s.id));
      return brut.filter((id): id is SyncSource => typeof id === "string" && ids.has(id));
    }
  } catch {
    // Stockage indisponible : choix par défaut.
  }
  return SOURCES_PAR_DEFAUT;
}

function ecrireSources(sources: SyncSource[]) {
  try {
    window.localStorage.setItem(CLE_SOURCES, JSON.stringify(sources));
  } catch {
    // Choix non mémorisé, sans conséquence.
  }
}

function ilYA(iso: string | undefined, now: number): string {
  if (!iso) return "jamais";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "jamais";
  const ms = Math.max(0, now - t);
  if (ms < 60_000) return "à l'instant";
  if (ms < HEURE) return `il y a ${Math.floor(ms / 60_000)} min`;
  if (ms < JOUR) return `il y a ${Math.floor(ms / HEURE)} h`;
  return `il y a ${Math.floor(ms / JOUR)} j`;
}

/** Plus ancienne date parmi les entités (une entité jamais synchronisée → undefined). */
function plusAncienne(dates: Array<string | undefined>): string | undefined {
  if (!dates.length || dates.some((d) => !d)) return undefined;
  return [...(dates as string[])].sort()[0];
}

function age(iso: string | undefined, now: number): number {
  const t = iso ? new Date(iso).getTime() : Number.NaN;
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : now - t;
}

/** Fraîcheur des données Pennylane + resynchronisation (rapide ou complète). */
/** Engrenage de la Gestion tréso : outils passés en enfants, puis fraîcheur et synchro Pennylane. */
export function MenuOutilsTreso({
  entites,
  children,
  triggerClassName,
}: {
  entites: Array<{ code: string; store: DafStore }>;
  children: React.ReactNode;
  /** Classes du bouton ⋯ (ex. cibles tactiles téléphone). */
  triggerClassName?: string;
}) {
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const [sources, setSources] = useState<SyncSource[]>(SOURCES_PAR_DEFAUT);
  useEffect(() => setSources(lireSources()), []);
  const basculer = (id: SyncSource, coche: boolean) => {
    setSources((prev) => {
      const next = coche ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id);
      ecrireSources(next);
      return next;
    });
  };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const pennylane = plusAncienne(entites.map((e) => e.store.lastSyncAt));
  const fournisseurs = plusAncienne(
    entites.map((e) => e.store.supplierSyncedAt ?? e.store.lastFullSyncAt),
  );
  const complete = plusAncienne(entites.map((e) => e.store.lastFullSyncAt));
  const enRetard = age(pennylane, now) > JOUR || age(fournisseurs, now) > 3 * JOUR;
  const codes = entites.map((e) => e.code);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            title="Sync Pennylane et export"
            aria-label="Sync Pennylane et export"
            className={cn(
              "inline-flex h-9 w-9 items-center justify-center rounded-md border border-input bg-background transition-colors hover:bg-muted",
              enRetard ? "text-warning" : "text-muted-foreground",
              triggerClassName,
            )}
          >
            {busy ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <MoreHorizontal className="h-4 w-4" />
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {children}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            Banque et clients {ilYA(pennylane, now)} · fournisseurs {ilYA(fournisseurs, now)} · sync
            complète {ilYA(complete, now)}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={busy} onClick={() => void runSync(codes, { mode: "light" })}>
            Sync rapide (banque, clients, fournisseurs récents)
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onClick={() => void runSync(codes, { mode: "full" })}>
            Sync complète (tout l'historique fournisseurs)
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={busy}>Sync sur mesure…</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                Les sources décochées gardent leurs données actuelles.
              </DropdownMenuLabel>
              {SYNC_SOURCES.map((s) => (
                <DropdownMenuCheckboxItem
                  key={s.id}
                  checked={sources.includes(s.id)}
                  onCheckedChange={(c) => basculer(s.id, c === true)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {s.label}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={busy || !sources.length}
                onClick={() => void runSync(codes, { mode: "light", sources })}
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                Synchroniser ({sources.length})
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </>
  );
}
