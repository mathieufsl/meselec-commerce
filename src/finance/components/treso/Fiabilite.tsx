import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Plus, RefreshCw, XCircle } from "lucide-react";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { euroK } from "@/finance/components/treso/Flottaison";
import { usePennylaneSyncWithProgress } from "@/finance/hooks/usePennylaneSyncWithProgress";
import type {
  AjoutFlux,
  Controle,
  NiveauControle,
  RapportFiabilite,
} from "@/finance/lib/treso/fiabilite";
import { cn } from "@/lib/utils";

const PASTILLE: Record<NiveauControle, string> = {
  ok: "bg-success",
  attention: "bg-warning",
  critique: "bg-error",
};

/** Voyant à côté du solde : vert si tout est fiable, sinon le nombre de points à vérifier. */
export function VoyantFiabilite({
  rapport,
  onOpen,
  compact = false,
}: {
  rapport: RapportFiabilite;
  onOpen: () => void;
  /** En-tête app : pastille + chiffre, sans libellé long. */
  compact?: boolean;
}) {
  const n = rapport.aTraiter.length;
  const label = n ? `${n} à vérifier` : "Fiable";
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        compact && "px-1",
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", PASTILLE[rapport.niveau])} />
      {compact ? n ? <span className="font-semibold tabular-nums">{n}</span> : null : label}
    </button>
  );
}

const ICONE: Record<NiveauControle, typeof CheckCircle2> = {
  ok: CheckCircle2,
  attention: AlertTriangle,
  critique: XCircle,
};
const TEINTE: Record<NiveauControle, string> = {
  ok: "text-success",
  attention: "text-warning",
  critique: "text-error",
};

/** Contenu du détail à droite : les points à traiter d'abord, puis ce qui est vérifié. */
export function PanneauFiabilite({
  rapport,
  multiSocietes,
  onAjouter,
  onOuvrirReglages,
}: {
  rapport: RapportFiabilite;
  multiSocietes: boolean;
  /** Ajoute des flux au prévisionnel (dépenses récurrentes détectées…). */
  onAjouter: (list: AjoutFlux[]) => void;
  /** Ouvre les réglages sur la société du contrôle (échéanciers). */
  onOuvrirReglages: (societeCode: string) => void;
}) {
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const ok = rapport.controles.filter((c) => c.niveau === "ok");
  const sync = (c: Controle) =>
    void runSync(c.societeCode.split(", "), {
      mode: c.id.startsWith("rappro:") ? "full" : "light",
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader className="border-b border-border/60 px-4 py-3 text-left">
        <SheetTitle className="pr-6">Fiabilité des données</SheetTitle>
        <SheetDescription className="text-xs">
          {rapport.aTraiter.length
            ? `${rapport.aTraiter.length} point${rapport.aTraiter.length > 1 ? "s" : ""} à vérifier avant de se fier au prévisionnel.`
            : "Banque, comptabilité et factures sont cohérentes."}
        </SheetDescription>
      </SheetHeader>
      <ul className="divide-y divide-border/60">
        {rapport.aTraiter.map((c) => (
          <CarteControle
            key={c.id}
            controle={c}
            multiSocietes={multiSocietes}
            busy={busy}
            onSync={() => sync(c)}
            onAjouter={onAjouter}
            onReglages={() => onOuvrirReglages(c.societeCode.split(", ")[0]!)}
          />
        ))}
      </ul>
      {ok.length ? (
        <div className="border-t border-border/60 px-4 py-3">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Vérifié</p>
          <ul className="space-y-1">
            {ok.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-xs">
                <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  <span className="font-medium">{c.titre}</span>
                  {multiSocietes ? (
                    <span className="text-muted-foreground"> · {c.societeCode}</span>
                  ) : null}
                  <span className="block text-muted-foreground">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dialog}
    </div>
  );
}

function CarteControle({
  controle: c,
  multiSocietes,
  busy,
  onSync,
  onAjouter,
  onReglages,
}: {
  controle: Controle;
  multiSocietes: boolean;
  busy: boolean;
  onSync: () => void;
  onAjouter: (list: AjoutFlux[]) => void;
  onReglages: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const Icone = ICONE[c.niveau];
  const items = c.items ?? [];
  const visibles = ouvert ? items : items.slice(0, 3);
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-2">
        <Icone className={cn("mt-0.5 h-4 w-4 shrink-0", TEINTE[c.niveau])} />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">{c.titre}</span>
            {multiSocietes ? (
              <span className="text-xs text-muted-foreground">{c.societeCode}</span>
            ) : null}
            {c.montant ? (
              <span className="ml-auto whitespace-nowrap text-sm font-semibold tabular-nums">
                {euroK(c.montant)}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{c.detail}</p>
          {visibles.length ? (
            <ul className="mt-2 space-y-0.5">
              {visibles.map((it, i) => (
                <li key={i} className="flex items-baseline gap-2 text-xs">
                  <span className="min-w-0 flex-1">
                    {it.label}
                    {it.detail ? (
                      <span className="text-muted-foreground"> · {it.detail}</span>
                    ) : null}
                  </span>
                  {it.montant != null ? (
                    <span className="whitespace-nowrap tabular-nums">{euroK(it.montant)}</span>
                  ) : null}
                  {it.ajout ? (
                    <button
                      type="button"
                      title="Ajouter chaque mois au prévisionnel"
                      aria-label={`Ajouter ${it.label} au prévisionnel`}
                      onClick={() => onAjouter([it.ajout!])}
                      className="rounded p-0.5 text-primary hover:bg-primary/10"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {items.length > 3 ? (
            <button
              type="button"
              onClick={() => setOuvert((v) => !v)}
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {ouvert ? "Réduire" : `Voir les ${items.length}`}
              <ChevronDown className={cn("h-3 w-3 transition-transform", ouvert && "rotate-180")} />
            </button>
          ) : null}
          {c.action ? (
            c.action.sync ? (
              <button
                type="button"
                disabled={busy}
                onClick={onSync}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
                {c.action.label}
              </button>
            ) : c.action.ajout ? (
              <button
                type="button"
                onClick={() => onAjouter(c.action!.ajout!)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="h-3.5 w-3.5" />
                {c.action.label}
              </button>
            ) : c.action.reglages ? (
              <button
                type="button"
                onClick={onReglages}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                {c.action.label}
              </button>
            ) : c.action.href ? (
              <a
                href={c.action.href}
                className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
              >
                {c.action.label} →
              </a>
            ) : null
          ) : null}
        </div>
      </div>
    </li>
  );
}
