// La session en cours (sa phase, son numéro et son heure de fin), gardée dans le navigateur pour survivre
// à un rechargement, à la fermeture de l'onglet ou à sa mise en veille. L'heure de fin suffit :
// le temps restant s'en déduit. Phase : 'work' (travail) ou 'break' (pause).

import { getItem, setItem, removeItem, onChange, runIfAvailable } from './storage.js';

const KEY_SESSION = 'pomodoro_session';

const PHASES = ['work', 'break'];

// Une session en pause (`paused: true`) garde le temps qu'il lui reste dans `remainingMs` : son heure de fin
// ne veut alors plus rien dire, elle sera recalculée à la reprise.
export function saveSession({ endsAt, durationMs, phase = 'work', round = 1, paused = false, remainingMs }) {
  const session = { endsAt, durationMs, phase, round };
  if (paused) Object.assign(session, { paused: true, remainingMs });
  setItem(KEY_SESSION, JSON.stringify(session));
}

// Renvoie { endsAt, durationMs, phase, round } (plus { paused: true, remainingMs } si elle est en pause) ou null s'il n'y a pas de session (ou si la valeur gardée est abîmée).
export function readSession() {
  const raw = getItem(KEY_SESSION);
  if (raw === null) return null;

  let session = null;
  try {
    session = JSON.parse(raw);
  } catch {
    // Valeur illisible : traitée plus bas.
  }
  // Une session enregistrée avant l'arrivée des pauses n'a ni phase ni numéro : c'est une session de travail n°1.
  const valid = session && Number.isFinite(session.endsAt) && Number.isFinite(session.durationMs) && session.durationMs > 0
    && (session.phase === undefined || PHASES.includes(session.phase))
    && (session.round === undefined || (Number.isInteger(session.round) && session.round >= 1))
    && (session.paused === undefined || (session.paused === true && Number.isFinite(session.remainingMs) && session.remainingMs >= 0));
  if (!valid) {
    removeItem(KEY_SESSION); // valeur abîmée : on l'oublie
    return null;
  }
  const normalized = { endsAt: session.endsAt, durationMs: session.durationMs, phase: session.phase ?? 'work', round: session.round ?? 1 };
  if (session.paused) Object.assign(normalized, { paused: true, remainingMs: session.remainingMs });
  return normalized;
}

export function clearSession() {
  removeItem(KEY_SESSION);
}

// Plusieurs onglets peuvent voir la même session se terminer. Un seul doit envoyer la pause à Spotify :
// celui qui « prend en charge » la fin renvoie true, les autres renvoient false.
// En le prenant, il remplace la session par la suivante (`next`), ou l'efface si `next` vaut null :
// d'un seul geste, pour que les autres onglets ne voient jamais « aucune session » entre deux phases.
// Le verrou porte l'heure de fin : il ne gêne pas la phase suivante.
const END_LOCK_HOLD_MS = 5000; // voir storage.js : le temps que les autres onglets voient la session effacée

export async function claimSessionEnd(endsAt, next = null) {
  const claimed = await runIfAvailable(`pomodoro-end-${endsAt}`, () => {
    const session = readSession();
    if (!session || session.endsAt !== endsAt) return false;
    if (next) saveSession(next);
    else clearSession();
    return true;
  }, { holdMs: END_LOCK_HOLD_MS });
  return claimed === true;
}

// Appelle `callback()` quand un AUTRE onglet démarre ou termine une session.
export function onSessionChange(callback) {
  onChange((key) => {
    if (key === null || key === KEY_SESSION) callback();
  });
}
