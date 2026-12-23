/** Exécution du robot DCE (workflow GitHub Actions), vue depuis l'appli. */
export type ExecutionRobot = {
  id: number;
  /** queued, waiting, pending, in_progress, completed… */
  statut: string;
  /** success, failure, cancelled… (null tant que l'exécution tourne). */
  conclusion: string | null;
  debut: string;
  url: string;
  /** schedule (passage du matin) ou workflow_dispatch (lancé depuis l'appli). */
  declenchement: string;
};

export type DiagnosticAttente = {
  texte: string;
  url: string | null;
  /** La demande semble perdue : proposer de la relancer. */
  relancer: boolean;
  /** Affichage en alerte (échec, blocage) plutôt qu'en attente normale. */
  alerte: boolean;
};

const MINUTE = 60_000;
const EN_ATTENTE = new Set(["queued", "waiting", "pending", "requested"]);

function depuis(iso: string, maintenant: number): string {
  const min = Math.max(0, Math.round((maintenant - new Date(iso).getTime()) / MINUTE));
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, "0")}`;
}

/**
 * Où en est une demande d'analyse que le robot n'a pas encore prise en main
 * (aucune étape écrite par le robot) : file d'attente derrière une autre
 * exécution, installation, échec au démarrage, ou demande perdue.
 * `executions` : null si l'état GitHub est inconnu (pas de jeton, réseau).
 */
export function diagnostiquerAttente(
  demandeAt: string,
  executions: ExecutionRobot[] | null,
  maintenant: number = Date.now(),
): DiagnosticAttente | null {
  const demande = new Date(demandeAt).getTime();
  const age = maintenant - demande;

  if (!executions) {
    return age > 10 * MINUTE
      ? {
          texte: `Le robot n'a pas démarré depuis ${depuis(demandeAt, maintenant)}`,
          url: null,
          relancer: true,
          alerte: true,
        }
      : null;
  }

  const enCours = executions.find((e) => e.statut === "in_progress");
  // GitHub crée l'exécution au moment de la demande (marge pour l'écart d'horloge).
  const apres = executions.filter((e) => new Date(e.debut).getTime() >= demande - MINUTE);
  const pourDemande = apres.find((e) => e.statut !== "completed") ?? apres[0] ?? null;

  const fileAttente = (url: string): DiagnosticAttente => {
    const bloque = enCours && maintenant - new Date(enCours.debut).getTime() > 40 * MINUTE;
    const quoi =
      enCours?.declenchement === "schedule" ? "le passage du matin" : "une autre exécution";
    return {
      texte: enCours
        ? `En file d'attente : le robot termine ${quoi}, démarrée il y a ${depuis(enCours.debut, maintenant)}` +
          (bloque ? " (elle semble bloquée : tu peux l'annuler sur GitHub)" : "")
        : "En file d'attente chez GitHub",
      url: enCours?.url ?? url,
      relancer: false,
      alerte: Boolean(bloque),
    };
  };

  if (pourDemande) {
    if (EN_ATTENTE.has(pourDemande.statut)) return fileAttente(pourDemande.url);
    if (pourDemande.statut === "in_progress")
      return {
        texte: "Robot en préparation (installation, 2 à 4 min)",
        url: pourDemande.url,
        relancer: false,
        alerte: false,
      };
    return {
      texte:
        pourDemande.conclusion === "success"
          ? "Le robot s'est terminé sans prendre cette demande"
          : pourDemande.conclusion === "cancelled"
            ? "L'exécution du robot a été annulée"
            : "Le robot s'est arrêté en erreur avant de lire le DCE",
      url: pourDemande.url,
      relancer: true,
      alerte: true,
    };
  }

  // Aucune exécution créée pour cette demande.
  if (enCours) return fileAttente(enCours.url);
  return age > 3 * MINUTE
    ? {
        texte: "Le robot n'a pas été lancé par GitHub",
        url: null,
        relancer: true,
        alerte: true,
      }
    : null;
}

/* ------------------------------------------------------------------ */
/* Avancement d'une analyse (barre de progression)                     */
/* ------------------------------------------------------------------ */

export const ETAPES_ROBOT = [
  "Demandée",
  "Robot lancé",
  "Téléchargement du DCE",
  "Lecture par Claude",
  "Terminé",
] as const;

export type EtatEtape = "fait" | "en_cours" | "bloque" | "a_venir";

export type AvancementRobot = {
  /** Étape atteinte (index dans ETAPES_ROBOT). */
  index: number;
  /** 0 à 100. */
  pourcent: number;
  bloque: boolean;
  etapes: Array<{ label: string; etat: EtatEtape }>;
};

/**
 * Situe une analyse dans le parcours du robot, à partir de l'étape qu'il a écrite
 * (`analyse_etape`) et, avant son démarrage, de l'état GitHub (`attente`).
 */
export function avancementRobot(a: {
  statut: string | null;
  etape: string | null;
  runUrl: string | null;
  /** Diagnostic avant démarrage (file GitHub, échec au lancement), s'il y en a un. */
  attente?: DiagnosticAttente | null;
}): AvancementRobot {
  const n = ETAPES_ROBOT.length;
  const e = (a.etape ?? "").trim();
  let index = 0;
  let bloque = false;

  if (a.statut && a.statut !== "a_faire" && a.statut !== "non_demande") {
    index = n - 1;
  } else if (/lecture (par claude|de l'avis)/i.test(e)) {
    index = 3;
  } else if (/^erreur/i.test(e)) {
    // L'erreur est placée là où elle s'est produite : chez Claude (clé, quota) ou avant.
    index = /x-api-key|anthropic|authentication_error|overloaded|rate_limit|claude/i.test(e)
      ? 3
      : 2;
    bloque = true;
  } else if (/nouvel essai/i.test(e)) {
    index = 2;
    bloque = true;
  } else if (
    /^t[ée]l[ée]chargement du dce/i.test(e) ||
    (/^[^:]{2,40} : /.test(e) && !/^(en file|dce non|rc\/cctp|adresse|plateforme non)/i.test(e))
  ) {
    index = 2;
  } else if (/^(robot d[ée]marr[ée]|en file)/i.test(e) || a.runUrl) {
    index = 1;
  } else if (a.attente) {
    index = a.attente.alerte ? 0 : 1;
    bloque = a.attente.alerte;
  } else if (/7h17/.test(e)) {
    bloque = true;
  }

  const fini = index === n - 1;
  const pourcent = fini ? 100 : Math.round(((index + (bloque ? 0 : 0.5)) / (n - 1)) * 100);
  return {
    index,
    pourcent,
    bloque,
    etapes: ETAPES_ROBOT.map((label, i) => ({
      label,
      etat:
        i < index || (fini && i === index)
          ? "fait"
          : i === index
            ? bloque
              ? "bloque"
              : "en_cours"
            : "a_venir",
    })),
  };
}

/**
 * Traduit une erreur brute du robot (souvent du JSON d'API) en message compréhensible.
 * Renvoie null si l'erreur n'est pas reconnue.
 */
export function expliquerErreurRobot(texte: string | null | undefined): string | null {
  const t = texte ?? "";
  if (!/^erreur/i.test(t.trim())) return null;
  if (/invalid x-api-key|authentication_error/i.test(t))
    return "Clé Claude du robot refusée : le secret ANTHROPIC_API_KEY de GitHub Actions est invalide ou expiré.";
  if (/credit balance|billing/i.test(t))
    return "Crédit Claude épuisé : recharger le compte sur console.anthropic.com.";
  if (/overloaded|529/i.test(t)) return "Claude est surchargé : relancer dans quelques minutes.";
  if (/rate_limit|429/i.test(t))
    return "Trop de demandes à Claude : relancer dans quelques minutes.";
  return null;
}
