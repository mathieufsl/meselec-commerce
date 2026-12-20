/** Événement pour relancer le tutoriel mobile (depuis le menu du profil). */
export const OPEN_TUTORIAL_EVENT = "rms:open-tutorial";

export function openMobileTutorial() {
  window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT));
}
