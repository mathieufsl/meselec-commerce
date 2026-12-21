/** Code société cible des écritures via setDafStore (mono-sélection uniquement). */
let writeSocieteCode = "MESELEC";

export function syncWriteSocieteCode(code: string) {
  writeSocieteCode = code;
}

export function getWriteSocieteCode(): string {
  return writeSocieteCode;
}
