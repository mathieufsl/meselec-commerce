import { useEffect, useMemo, useState } from "react";
import { Check, HardHat, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { euroK } from "@/finance/components/treso/Flottaison";
import type { ProjectedCaSnapshot } from "@/finance/lib/dafTypes";
import {
  nomAffairePipeline,
  suggestionsPipelineAffaires,
  type SuggestionPipelineAffaire,
} from "@/finance/lib/treso/pipelineAffaires";
import type { TresoReglages, TypeClient } from "@/finance/lib/treso/types";
import { cn } from "@/lib/utils";

type PatchPipeline = {
  dateEncaissement?: string | null;
  affacture?: boolean | null;
  pipelineMois?: string | null;
  pipelineAccepte?: boolean | null;
  pipelineMontantHt?: number | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  societeCode: string;
  snapshot: ProjectedCaSnapshot | null;
  reglages: TresoReglages;
  classifyClient: (name: string | undefined, r: TresoReglages) => TypeClient;
  delaiForType: (type: TypeClient, r: TresoReglages) => number;
  onPatch: (societeCode: string, projectId: string, patch: PatchPipeline) => void;
  side?: "right" | "bottom";
};

function fmtMois(mk: string): string {
  const [y, m] = mk.split("-");
  const labels = [
    "janv.",
    "févr.",
    "mars",
    "avr.",
    "mai",
    "juin",
    "juil.",
    "août",
    "sept.",
    "oct.",
    "nov.",
    "déc.",
  ];
  const i = Number(m) - 1;
  return `${labels[i] ?? m} ${y}`;
}

function LigneSuggestion({
  s,
  societeCode,
  onPatch,
}: {
  s: SuggestionPipelineAffaire;
  societeCode: string;
  onPatch: Props["onPatch"];
}) {
  const { titre, sousTitre } = nomAffairePipeline(s);
  const [saisie, setSaisie] = useState(String(s.montantHt || ""));
  const [dateEnc, setDateEnc] = useState(s.dateEncaissement);
  const [dateManquante, setDateManquante] = useState(false);
  useEffect(() => {
    setSaisie(String(s.montantHt || ""));
  }, [s.montantHt, s.projectId]);
  useEffect(() => {
    setDateEnc(s.dateEncaissement);
    setDateManquante(false);
  }, [s.dateEncaissement, s.projectId]);

  const commitMontant = (raw: string) => {
    const n = Number(String(raw).replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) {
      setSaisie(String(s.montantHt || ""));
      return;
    }
    const rounded = Math.round(n * 100) / 100;
    setSaisie(String(rounded));
    if (Math.abs(rounded - s.montantCalculeHt) < 0.005) {
      onPatch(societeCode, s.projectId, {
        pipelineMois: s.monthKeyCible,
        pipelineMontantHt: null,
      });
    } else {
      onPatch(societeCode, s.projectId, {
        pipelineMois: s.monthKeyCible,
        pipelineMontantHt: rounded,
      });
    }
  };

  const accepter = () => {
    if (!dateEnc || !/^\d{4}-\d{2}-\d{2}$/.test(dateEnc)) {
      setDateManquante(true);
      return;
    }
    setDateManquante(false);
    const n = Number(String(saisie).replace(/\s/g, "").replace(",", "."));
    const montant = Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : s.montantHt;
    onPatch(societeCode, s.projectId, {
      pipelineMois: s.monthKeyCible,
      pipelineAccepte: true,
      affacture: s.affacture,
      dateEncaissement: dateEnc,
      pipelineMontantHt:
        Math.abs(montant - s.montantCalculeHt) < 0.005 ? null : montant,
    });
  };
  const refuser = () =>
    onPatch(societeCode, s.projectId, {
      pipelineMois: s.monthKeyCible,
      pipelineAccepte: false,
    });
  const reset = () =>
    onPatch(societeCode, s.projectId, {
      pipelineMois: null,
      pipelineAccepte: null,
      pipelineMontantHt: null,
      dateEncaissement: null,
    });

  const ttc = (Number(String(saisie).replace(/\s/g, "").replace(",", ".")) || 0) * 1.2;

  return (
    <li
      className={cn(
        "space-y-2 border-b border-border/60 px-4 py-3 last:border-b-0",
        s.decision === "accepte" && "bg-success/5",
        s.decision === "refuse" && "bg-muted/40 opacity-70",
      )}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-snug">{titre}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          {[sousTitre, s.statut].filter(Boolean).join(" · ") || "Affaire ERP"}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-muted-foreground">
        <span>Devis</span>
        <span className="text-right">{s.caSigneHt != null ? euroK(s.caSigneHt) : "—"}</span>
        <span>Déjà projeté {fmtMois(s.monthKeySource)}</span>
        <span className="text-right">{euroK(s.caProjeteMoisHt)}</span>
        <span>Reliquat calculé</span>
        <span className="text-right">{euroK(s.montantCalculeHt)}</span>
        {s.joursBudget != null ? (
          <>
            <span>Jours chiffrés</span>
            <span className="text-right">
              {s.joursConsommes.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} /{" "}
              {s.joursBudget.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}
              {s.joursMoMoisSuivant > 0
                ? ` · +${s.joursMoMoisSuivant.toLocaleString("fr-FR", {
                    maximumFractionDigits: 1,
                  })} j mois suiv.`
                : ""}
            </span>
          </>
        ) : null}
        {s.couvertParCaProjete ? (
          <>
            <span>CA projeté {fmtMois(s.monthKeyCible)}</span>
            <span className="text-right text-primary">
              sync {euroK(s.montantCaProjeteCibleHt ?? 0)}
            </span>
          </>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 space-y-1">
          <span className="text-[11px] text-muted-foreground">
            Montant HT → {fmtMois(s.monthKeyCible)}
            {s.montantForce ? " (saisi)" : ""}
          </span>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              className="h-8 tabular-nums text-sm"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              onBlur={() => commitMontant(saisie)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            {s.montantForce ? (
              <button
                type="button"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Remettre le reliquat calculé"
                aria-label="Remettre le reliquat calculé"
                onClick={() => {
                  setSaisie(String(s.montantCalculeHt));
                  onPatch(societeCode, s.projectId, {
                    pipelineMois: s.monthKeyCible,
                    pipelineMontantHt: null,
                  });
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <p className="text-[11px] tabular-nums text-success">≈ {euroK(ttc)} TTC</p>
        </label>
        <label className="min-w-0 space-y-1">
          <span className="text-[11px] text-muted-foreground">Date d&apos;encaissement</span>
          <Input
            type="date"
            required
            className={cn(
              "h-8 text-sm",
              dateManquante && "border-error ring-1 ring-error/40",
            )}
            value={dateEnc}
            onChange={(e) => {
              setDateEnc(e.target.value);
              setDateManquante(false);
              if (s.decision === "accepte" && e.target.value) {
                onPatch(societeCode, s.projectId, { dateEncaissement: e.target.value });
              }
            }}
          />
          {dateManquante ? (
            <p className="text-[11px] text-error">Indiquez la date avant d&apos;accepter.</p>
          ) : null}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex rounded-md bg-muted p-0.5">
          <button
            type="button"
            className={cn(
              "rounded px-2 py-1 text-[11px] font-medium",
              !s.affacture ? "bg-card shadow-sm" : "text-muted-foreground",
            )}
            onClick={() => onPatch(societeCode, s.projectId, { affacture: false })}
          >
            Banque
          </button>
          <button
            type="button"
            className={cn(
              "rounded px-2 py-1 text-[11px] font-medium",
              s.affacture ? "bg-card text-[#7c3aed] shadow-sm" : "text-muted-foreground",
            )}
            onClick={() => onPatch(societeCode, s.projectId, { affacture: true })}
          >
            Factor
          </button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {s.decision === "attente" ? (
            <>
              <Button type="button" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={accepter}>
                <Check className="h-3.5 w-3.5" />
                Oui, facturer
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-xs"
                onClick={refuser}
              >
                <X className="h-3.5 w-3.5" />
                Non
              </Button>
            </>
          ) : (
            <>
              <span
                className={cn(
                  "text-[11px] font-medium",
                  s.decision === "accepte" ? "text-success" : "text-muted-foreground",
                )}
              >
                {s.decision === "accepte" ? "Inclus en tréso" : "Écarté"}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={reset}
              >
                Revoir
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

export function SuggestionsAffairesPanel({
  open,
  onClose,
  societeCode,
  snapshot,
  reglages,
  classifyClient,
  delaiForType,
  onPatch,
  side = "right",
}: Props) {
  const list = useMemo(
    () =>
      suggestionsPipelineAffaires({
        snapshot,
        reglages,
        societeCode,
        classifyClient,
        delaiForType,
      }),
    [snapshot, reglages, societeCode, classifyClient, delaiForType],
  );
  const attente = list.filter((s) => s.decision === "attente");
  const decidees = list.filter((s) => s.decision !== "attente");
  const totalHt = attente.reduce((s, x) => s + x.montantHt, 0);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={side}
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          side === "bottom" ? "h-[85dvh]" : "w-full sm:max-w-md",
        )}
      >
        <SheetHeader className="shrink-0 border-b border-border/60 px-4 py-3 text-left">
          <SheetTitle className="flex items-center gap-2">
            <HardHat className="h-4 w-4" />
            Affaires à terminer
          </SheetTitle>
          <SheetDescription>
            Projets commencés dont le CA projeté du mois ne couvre pas tout le reste à facturer.
            Ajustez le montant HT, choisissez banque / factor, puis acceptez pour l&apos;injecter
            dans la tréso.
          </SheetDescription>
        </SheetHeader>

        {attente.length ? (
          <p className="shrink-0 border-b border-border/60 bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{attente.length}</span> suggestion
            {attente.length > 1 ? "s" : ""} · ~{euroK(totalHt)} HT / {euroK(totalHt * 1.2)} TTC
          </p>
        ) : null}

        <ul className="min-h-0 flex-1 overflow-y-auto">
          {!list.length ? (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              Aucune affaire commencée avec un reliquat hors CA projeté du mois.
            </li>
          ) : (
            <>
              {attente.map((s) => (
                <LigneSuggestion
                  key={s.projectId}
                  s={s}
                  societeCode={societeCode}
                  onPatch={onPatch}
                />
              ))}
              {decidees.length ? (
                <li className="bg-muted/30 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Déjà tranchées
                </li>
              ) : null}
              {decidees.map((s) => (
                <LigneSuggestion
                  key={s.projectId}
                  s={s}
                  societeCode={societeCode}
                  onPatch={onPatch}
                />
              ))}
            </>
          )}
        </ul>

        <div className="shrink-0 border-t border-border/60 px-4 py-3">
          <Button type="button" variant="outline" className="w-full" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
