import assert from "node:assert/strict";

export { assert };

/** Égalité à l'euro près, pour les totaux calculés. */
export function procheDe(reel: number, attendu: number, msg: string) {
  assert.ok(Math.abs(reel - attendu) < 1, `${msg} : ${reel} au lieu de ${attendu}`);
}
