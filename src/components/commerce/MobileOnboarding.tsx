import { useEffect, useRef, useState, type ReactNode } from "react";
import { Briefcase, Filter, Hand, Menu, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OPEN_TUTORIAL_EVENT } from "@/lib/mobileTutorial";

/** Clé locale : le tutoriel ne s'affiche qu'une fois par appareil. */
const STORAGE_KEY = "rms:tuto-mobile:v1";

type Step = {
  icon: LucideIcon;
  tone: string;
  title: string;
  text: string;
  tips?: ReactNode[];
};

const STEPS: Step[] = [
  {
    icon: Sparkles,
    tone: "bg-primary/12 text-primary",
    title: "Bienvenue sur RMSCom",
    text: "Le suivi commercial MESELEC dans ta poche : appels d'offres, prospection, catalogues. Tout est enregistré en direct, pour toute l'équipe.",
  },
  {
    icon: Briefcase,
    tone: "bg-primary/12 text-primary",
    title: "Les appels d'offres",
    text: "En bas à gauche : la liste des AO, triée par date limite.",
    tips: [
      <>
        <b className="text-red-600">Rouge</b> : à rendre demain ou aujourd'hui
      </>,
      <>
        <b className="text-red-600">À attribuer</b> : personne ne chiffre encore
      </>,
      <>
        <b className="text-orange-600">Visite obligatoire</b> et{" "}
        <b className="text-red-600">Certif</b> manquante sont signalées sur la carte
      </>,
    ],
  },
  {
    icon: Filter,
    tone: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    title: "Trouver vite",
    text: "La recherche fouille tout : titre, acheteur, chiffreur, lots…",
    tips: [
      "Les pastilles du haut filtrent par statut (En cours, Analyse…)",
      "Les filtres rapides se cumulent : « À rendre sous 7 j », « Chiffreur à attribuer »…",
      "Touche une deuxième fois une pastille pour l'enlever",
    ],
  },
  {
    icon: Hand,
    tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    title: "Mettre à jour un AO",
    text: "Touche une carte pour ouvrir sa fiche.",
    tips: [
      "Change le statut d'un geste",
      "Chiffreur, lots, visite, certifs : c'est enregistré dès que tu quittes le champ",
      "Accès direct au dossier SharePoint, à l'annonce et aux documents",
    ],
  },
  {
    icon: Menu,
    tone: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
    title: "Le reste est dans\u00a0«\u00a0Menu\u00a0»",
    text: "En bas à droite : Prospection, Catalogues BPU, Fournisseurs, Croissance externe…",
    tips: [
      "En prospection, touche le numéro affiché sur la carte pour appeler directement",
      "Ce tutoriel reste disponible dans ton profil (rond en haut à droite)",
    ],
  },
];

function isPhone() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
}

/**
 * Tutoriel affiché la première fois qu'on ouvre l'app sur téléphone.
 * Balayage gauche/droite, « Passer » à tout moment.
 */
export function MobileOnboarding() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    try {
      if (isPhone() && !localStorage.getItem(STORAGE_KEY)) setOpen(true);
    } catch {
      /* stockage indisponible (navigation privée) : on n'affiche rien */
    }
    const onOpen = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_TUTORIAL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TUTORIAL_EVENT, onOpen);
  }, []);

  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    setOpen(false);
  };
  const last = step === STEPS.length - 1;
  const next = () => (last ? close() : setStep((s) => s + 1));
  const prev = () => setStep((s) => Math.max(0, s - 1));
  const current = STEPS[step]!;
  const Icon = current.icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tutoriel"
      className="fixed inset-0 z-[100] flex flex-col bg-background lg:hidden"
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchX.current;
        const end = e.changedTouches[0]?.clientX;
        touchX.current = null;
        if (start == null || end == null) return;
        if (start - end > 50) next();
        else if (end - start > 50) prev();
      }}
    >
      <div className="flex shrink-0 items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))]">
        <span className="text-sm font-medium tabular-nums text-muted-foreground">
          {step + 1} / {STEPS.length}
        </span>
        {!last ? (
          <button
            type="button"
            onClick={close}
            className="h-10 rounded-full px-4 text-sm font-medium text-muted-foreground active:bg-muted"
          >
            Passer
          </button>
        ) : null}
      </div>

      <div
        key={step}
        className="flex flex-1 flex-col justify-center px-7 animate-in fade-in slide-in-from-right-4 duration-300"
      >
        <span
          className={cn(
            "mb-6 flex h-16 w-16 items-center justify-center rounded-2xl",
            current.tone,
          )}
        >
          <Icon className="h-8 w-8" />
        </span>
        <h2 className="text-[1.75rem] font-bold leading-tight tracking-tight">{current.title}</h2>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">{current.text}</p>
        {current.tips ? (
          <ul className="mt-6 space-y-3">
            {current.tips.map((tip, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-snug">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="shrink-0 space-y-5 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex justify-center gap-1.5" aria-hidden>
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30",
              )}
            />
          ))}
        </div>
        <div className="flex gap-3">
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              className="h-12 flex-1 text-base"
              onClick={prev}
            >
              Retour
            </Button>
          ) : null}
          <Button type="button" className="h-12 flex-[2] text-base" onClick={next}>
            {last ? "C'est parti" : "Suivant"}
          </Button>
        </div>
      </div>
    </div>
  );
}
