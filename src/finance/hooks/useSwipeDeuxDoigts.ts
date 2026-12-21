import { useEffect, useRef } from "react";

const SEUIL_PX = 120;
/** Fin de geste : plus aucun événement molette (inertie comprise) depuis ce délai. */
const FIN_GESTE_MS = 180;

function defileHorizontalement(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Glissement horizontal à deux doigts sur le trackpad : doigts vers la gauche → onGauche,
 * vers la droite → onDroite. Ignoré au-dessus des zones qui défilent horizontalement (frise,
 * tableaux) ; bloque le « page précédente » du navigateur tant que le hook est actif.
 */
export function useSwipeDeuxDoigts({
  onGauche,
  onDroite,
  actif = true,
}: {
  onGauche: () => void;
  onDroite: () => void;
  actif?: boolean;
}) {
  const handlers = useRef({ onGauche, onDroite });
  handlers.current = { onGauche, onDroite };

  useEffect(() => {
    if (!actif) return;
    const html = document.documentElement;
    const body = document.body;
    const avant = [html.style.overscrollBehaviorX, body.style.overscrollBehaviorX];
    html.style.overscrollBehaviorX = "none";
    body.style.overscrollBehaviorX = "none";

    let cumul = 0;
    let declenche = false;
    let timer: number | undefined;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return;
      if (defileHorizontalement(e.target)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        cumul = 0;
        declenche = false;
      }, FIN_GESTE_MS);
      if (declenche) return;
      cumul += e.deltaX;
      if (cumul > SEUIL_PX) {
        declenche = true;
        handlers.current.onGauche();
      } else if (cumul < -SEUIL_PX) {
        declenche = true;
        handlers.current.onDroite();
      }
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.clearTimeout(timer);
      html.style.overscrollBehaviorX = avant[0]!;
      body.style.overscrollBehaviorX = avant[1]!;
    };
  }, [actif]);
}
