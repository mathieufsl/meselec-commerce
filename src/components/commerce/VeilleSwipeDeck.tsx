import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, HelpCircle, X } from "lucide-react";
import type { VeilleAnnonceRow } from "@/lib/veille";
import { cn } from "@/lib/utils";

type Sens = "gauche" | "droite" | "haut";

const SEUIL = 90;

const ETIQUETTES: Record<Sens, { texte: string; cls: string }> = {
  gauche: { texte: "Pas pour nous", cls: "border-red-500 text-red-600 -rotate-12" },
  droite: { texte: "Doute", cls: "border-amber-500 text-amber-600 rotate-12" },
  haut: { texte: "Validé", cls: "border-emerald-500 text-emerald-600" },
};

/**
 * Tri des annonces sur téléphone, une carte à la fois, avec TOUT le détail de l'annonce
 * (la carte défile). Gauche : pas pour nous · droite : doute · haut : validé (envoyé aux AO).
 * Les gestes horizontaux marchent sur toute la carte ; le geste vers le haut part de la
 * poignée en tête de carte (le reste de la carte défile). Boutons équivalents en bas.
 */
export function VeilleSwipeDeck({
  annonce,
  position,
  total,
  occupe,
  onGauche,
  onDroite,
  onHaut,
  onFermer,
  renderDetail,
}: {
  annonce: VeilleAnnonceRow | null;
  position: number;
  total: number;
  occupe: boolean;
  onGauche: (a: VeilleAnnonceRow) => void;
  onDroite: (a: VeilleAnnonceRow) => void;
  onHaut: (a: VeilleAnnonceRow) => void;
  onFermer: () => void;
  renderDetail: (a: VeilleAnnonceRow) => React.ReactNode;
}) {
  const [delta, setDelta] = useState({ x: 0, y: 0 });
  const [sortie, setSortie] = useState<Sens | null>(null);
  const geste = useRef<{
    x: number;
    y: number;
    id: number;
    poignee: boolean;
    axe: "h" | "v" | null;
  } | null>(null);
  const corps = useRef<HTMLDivElement>(null);

  // Nouvelle carte : position de départ, détail remonté en haut.
  useEffect(() => {
    setDelta({ x: 0, y: 0 });
    setSortie(null);
    corps.current?.scrollTo({ top: 0 });
  }, [annonce?.id]);

  function decider(sens: Sens) {
    if (!annonce || sortie || occupe) return;
    setSortie(sens);
    window.setTimeout(() => {
      if (sens === "gauche") onGauche(annonce);
      else if (sens === "droite") onDroite(annonce);
      else onHaut(annonce);
      // « Pas pour nous » ouvre le choix du motif : si on l'annule, la carte revient.
      setSortie(null);
      setDelta({ x: 0, y: 0 });
    }, 220);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (sortie || e.pointerType === "mouse") return;
    const poignee = !!(e.target as HTMLElement).closest("[data-poignee]");
    geste.current = { x: e.clientX, y: e.clientY, id: e.pointerId, poignee, axe: null };
  }
  function onPointerMove(e: React.PointerEvent) {
    const g = geste.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.axe) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.axe = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
      // Vertical hors poignée : c'est le défilement du détail, pas un geste.
      if (g.axe === "v" && !g.poignee) {
        geste.current = null;
        return;
      }
    }
    setDelta(g.axe === "h" ? { x: dx, y: 0 } : { x: 0, y: Math.min(0, dy) });
  }
  function onPointerEnd() {
    const g = geste.current;
    geste.current = null;
    if (!g) return;
    if (delta.x <= -SEUIL) decider("gauche");
    else if (delta.x >= SEUIL) decider("droite");
    else if (delta.y <= -SEUIL) decider("haut");
    else setDelta({ x: 0, y: 0 });
  }

  const sensCourant: Sens | null =
    sortie ??
    (delta.x <= -30 ? "gauche" : delta.x >= 30 ? "droite" : delta.y <= -30 ? "haut" : null);
  const force = Math.min(1, Math.max(Math.abs(delta.x), Math.abs(delta.y)) / SEUIL);
  const transform = sortie
    ? sortie === "gauche"
      ? "translate(-140%, 0) rotate(-18deg)"
      : sortie === "droite"
        ? "translate(140%, 0) rotate(18deg)"
        : "translate(0, -130%)"
    : `translate(${delta.x}px, ${delta.y}px) rotate(${delta.x / 18}deg)`;
  const enMouvement = delta.x !== 0 || delta.y !== 0;

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => (o ? undefined : onFermer())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-muted outline-none dark:bg-background"
        >
          <header className="flex shrink-0 items-center justify-between px-3 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={onFermer}
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground active:bg-background/70"
            >
              <X className="h-5 w-5" />
              <span className="sr-only">Fermer</span>
            </button>
            <DialogPrimitive.Title className="text-[15px] font-semibold">
              {annonce ? (
                <>
                  Tri{" "}
                  <span className="tabular-nums text-muted-foreground">
                    {position} / {total}
                  </span>
                </>
              ) : (
                "Tri terminé"
              )}
            </DialogPrimitive.Title>
            <div className="w-10" />
          </header>

          <div className="relative min-h-0 flex-1 px-3 pb-2">
            {annonce ? (
              <div
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                style={{ transform }}
                className={cn(
                  "relative flex h-full flex-col overflow-hidden rounded-3xl border bg-card shadow-xl",
                  !enMouvement || sortie ? "transition-transform duration-200 ease-out" : "",
                )}
              >
                <div
                  data-poignee
                  className="flex shrink-0 touch-none flex-col items-center pb-1 pt-2"
                >
                  <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
                  <span className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                    Glisser ici vers le haut pour valider
                  </span>
                </div>
                <div
                  ref={corps}
                  className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain"
                >
                  {renderDetail(annonce)}
                </div>

                {sensCourant ? (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-16 flex justify-center"
                    style={{ opacity: sortie ? 1 : force }}
                  >
                    <span
                      className={cn(
                        "rounded-xl border-4 bg-card/90 px-4 py-1.5 text-2xl font-extrabold uppercase",
                        ETIQUETTES[sensCourant].cls,
                      )}
                    >
                      {ETIQUETTES[sensCourant].texte}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <Check className="h-12 w-12 text-emerald-600" />
                <p className="text-lg font-semibold">Tout est trié</p>
                <button
                  type="button"
                  onClick={onFermer}
                  className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
                >
                  Revenir à la liste
                </button>
              </div>
            )}
          </div>

          {annonce ? (
            <footer className="flex shrink-0 items-start justify-center gap-6 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
              <BoutonRond
                label="Pas pour nous"
                onClick={() => decider("gauche")}
                className="border-red-200 text-red-600 dark:border-red-900"
              >
                <X className="h-7 w-7" />
              </BoutonRond>
              <BoutonRond
                label="Validé"
                onClick={() => decider("haut")}
                grand
                className="border-emerald-200 text-emerald-600 dark:border-emerald-900"
              >
                <Check className="h-9 w-9" />
              </BoutonRond>
              <BoutonRond
                label="Doute"
                onClick={() => decider("droite")}
                className="border-amber-200 text-amber-600 dark:border-amber-900"
              >
                <HelpCircle className="h-7 w-7" />
              </BoutonRond>
            </footer>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function BoutonRond({
  label,
  onClick,
  grand,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  grand?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={cn(
          "flex items-center justify-center rounded-full border-2 bg-card shadow-md active:scale-95",
          grand ? "h-[72px] w-[72px]" : "h-14 w-14",
          className,
        )}
      >
        {children}
      </button>
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
    </div>
  );
}
