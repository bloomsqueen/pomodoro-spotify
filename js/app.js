// Point d'entrée : relie la page (boutons, affichage), le timer et Spotify.
// Le timer démarre la musique, et la met en pause à la fin.

import { DEFAULT_FORMULA_ID, FORMULAS } from './config.js';
import { getItem, onChange, setItem } from './storage.js';
import { createTimer, formatTime } from './timer.js';
import { playChime, prepareSound, resetTitle, setTitle } from './signal.js';
import { claimSessionEnd, clearSession, onSessionChange, readSession, saveSession } from './session.js';
import {
  handleRedirect, isLoggedIn, login, logout, onConnectionChange, pausePlayback, redirectUriProblem, resumePlayback,
} from './spotify.js';

const timerDisplay = document.getElementById('timer-display');
const phaseLabel = document.getElementById('etiquette-timer');
const startButton = document.getElementById('start-button');
const stopButton = document.getElementById('stop-button');
const pauseButton = document.getElementById('pause-button');
const pauseLabel = document.getElementById('pause-label');
const startLabel = document.getElementById('start-label');
const connectButton = document.getElementById('connect-button');
const logoutButton = document.getElementById('logout-button');
const message = document.getElementById('message');

const MINUTE_MS = 60 * 1000;
const FORMULA_KEY = 'pomodoro_formula';
const formulaChoices = document.getElementById('formula-choices');

// La formule choisie (travail / pause). Elle ne sert qu'à démarrer un cycle : ensuite chaque session
// garde les durées du cycle en cours (`workMs`, `restMs`), même si on change de formule entre-temps.
function loadFormula() {
  const id = getItem(FORMULA_KEY);
  return FORMULAS.find((f) => f.id === id) ?? FORMULAS.find((f) => f.id === DEFAULT_FORMULA_ID);
}
let formula = loadFormula();
const durationsOf = (f) => ({ workMs: f.work * MINUTE_MS, restMs: f.rest * MINUTE_MS });
const workMinutes = (session) => Math.round(session.workMs / MINUTE_MS);
const PHASE_NAMES = { work: 'Travail', break: 'Pause' };
const IDLE_LABEL = 'Temps restant';

// La session affichée : { phase, round, durationMs, endsAt }. null quand rien ne tourne.
let currentSession = null;

const timer = createTimer({
  durationMs: 0, // inutilisé : on donne toujours l'heure de fin à timer.start()
  onTick(remainingSeconds) {
    timerDisplay.textContent = formatTime(remainingSeconds);
    setTitle(remainingSeconds, PHASE_NAMES[currentSession.phase]);
  },
  onEnd() {
    return endPhase(currentSession);
  },
});

// Combien de temps s'est écoulé depuis la fin, dit simplement.
function formatAgo(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'il y a moins d\'une minute';
  if (minutes < 120) return `il y a ${minutes} min`;
  return `il y a ${Math.round(minutes / 60)} h`;
}

const formatClock = (time) => new Date(time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

const LATE_AFTER_MS = 10 * 1000; // au-delà, on considère que la page n'a pas pu réagir à l'heure
// Si la pause a fini il y a plus longtemps que ça (page endormie, ordinateur fermé…), on ne relance pas
// la musique tout seul : la personne n'est sans doute plus devant l'écran. Elle clique sur « Démarrer ».
// (Le seuil est la durée de la pause du cycle en cours.)

// La pause qui suit la session de travail `round`, ou la nouvelle session de travail qui démarre à `startsAt`.
// `durations` : { workMs, restMs } du cycle (une session existante convient).
const breakSession = (round, endsAt, { workMs, restMs }) => ({ phase: 'break', round, durationMs: restMs, workMs, restMs, endsAt });
const workSession = (round, startsAt, { workMs, restMs }) => ({ phase: 'work', round, durationMs: workMs, workMs, restMs, endsAt: startsAt + workMs });

// Ce que montre la page pendant une phase (et au repos quand `session` vaut null).
function showPhase(session) {
  const paused = session !== null && session.paused === true;
  document.body.classList.toggle('is-break', session !== null && session.phase === 'break');
  document.body.classList.toggle('is-paused', paused);
  phaseLabel.textContent = session ? `${PHASE_NAMES[session.phase]} · session ${session.round}${paused ? ' · timer en pause' : ''}` : IDLE_LABEL;
  pauseLabel.textContent = paused ? 'Reprendre le timer' : 'Pause du timer';
  // Deux barres, ou flèche « play » quand c'est figé. (toggleAttribute : la propriété `hidden` n'existe pas sur un SVG.)
  pauseButton.querySelector('.icon-pause').toggleAttribute('hidden', paused);
  pauseButton.querySelector('.icon-play').toggleAttribute('hidden', !paused);
}

// Deux sessions sont « la même » si elles ont la même heure de fin et le même état (en marche ou en pause).
const sameSession = (a, b) => a.endsAt === b.endsAt && (a.paused === true) === (b.paused === true);

// On affiche une session en cours (démarrée ici, retrouvée après un rechargement, ou venue d'un autre onglet).
function beginRunning(session) {
  currentSession = session;
  document.body.classList.add('is-running');
  showPhase(session);
  updateConnectionUi();
  timer.start(session.endsAt);
}

// On affiche une session en pause : le temps est figé, rien ne se déclenche.
function beginPaused(session) {
  timer.stop();
  currentSession = session;
  document.body.classList.add('is-running');
  showPhase(session);
  const remainingSeconds = Math.ceil(session.remainingMs / 1000);
  timerDisplay.textContent = formatTime(remainingSeconds);
  setTitle(remainingSeconds, `${PHASE_NAMES[session.phase]} (timer en pause)`);
  updateConnectionUi();
}

// Plus rien ne tourne : on remet la page au repos.
function goIdle() {
  timer.stop();
  currentSession = null;
  document.body.classList.remove('is-running');
  showPhase(null);
  resetTitle();
  updateConnectionUi(); // remet aussi l'affichage de la formule choisie
}

// Une phrase honnête sur le résultat d'une commande de pause.
function pauseSentence(result) {
  if (result.ok) return result.already ? 'Spotify était déjà en pause.' : 'Spotify est en pause.';
  return `Mais Spotify n'a pas pu être mis en pause : mets-le en pause toi-même. ${explainError(result)}`;
}

// Fin d'une phase : un seul onglet s'en occupe (celui qui « prend en charge » la fin). Il enchaîne avec
// la phase suivante : après le travail, la pause (musique coupée) ; après la pause, une nouvelle session de
// travail avec la musique. Si la page n'a pas pu réagir à l'heure (onglet fermé, endormi ou gelé), on le dit.
async function endPhase(session) {
  if (currentSession !== session) return; // une autre session a pris la place entre-temps
  timerDisplay.textContent = formatTime(0);

  const now = Date.now();
  const lateMs = now - session.endsAt;
  const late = lateMs > LATE_AFTER_MS;

  // Quelle est la phase suivante ? (null : on s'arrête là et la personne relancera.)
  let next = null;
  let breakAlreadyOver = false; // la session de travail ET la pause qui suit sont déjà finies
  if (session.phase === 'work') {
    const breakEnd = session.endsAt + session.restMs;
    if (breakEnd > now) next = breakSession(session.round, breakEnd, session);
    else {
      breakAlreadyOver = true;
      if (now - breakEnd <= session.restMs) next = workSession(session.round + 1, now, session);
    }
  } else if (lateMs <= session.restMs) {
    next = workSession(session.round + 1, now, session);
  }

  if (!(await claimSessionEnd(session.endsAt, next))) {
    // Un autre onglet s'en occupe : il enregistre la suite, et cette page l'affichera en la recevant.
    if (currentSession === session) message.textContent = 'Temps écoulé ! Un autre onglet s\'occupe de la suite.';
    return;
  }

  if (!late) playChime(); // un signal qui ne dépend pas de la musique ; inutile s'il arrive très en retard

  if (session.phase === 'work' && !breakAlreadyOver) await finishWork(session, next, late, lateMs);
  else if (session.phase === 'work') await restartAfterLongAbsence(session, next, lateMs);
  else await finishBreak(session, next, late, lateMs);
}

// Fin d'une session de travail : on coupe la musique, puis la pause commence.
async function finishWork(session, breakNext, late, lateMs) {
  const intro = late
    ? `Ta session s'est terminée ${formatAgo(lateMs)}, pendant que la page n'était pas active.`
    : 'Temps écoulé !';
  const result = await pausePlayback();
  beginRunning(breakNext);
  message.textContent = `${intro} ${pauseSentence(result)} C'est la pause, jusqu'à ${formatClock(breakNext.endsAt)}.`;
}

// La session de travail et la pause sont toutes les deux finies pendant que la page n'était pas active.
async function restartAfterLongAbsence(session, next, lateMs) {
  const overshoot = `Ta session s'est terminée ${formatAgo(lateMs)}, pendant que la page n'était pas active : ta pause a duré plus longtemps que prévu.`;
  if (!next) {
    // Trop longtemps : on coupe la musique si elle joue encore, et on laisse la personne relancer.
    const result = await pausePlayback();
    goIdle();
    message.textContent = `${overshoot} ${pauseSentence(result)}${result.ok || result.reason !== 'expired' ? ' Clique sur « Démarrer » quand tu veux reprendre.' : ''}`;
    return;
  }
  // La musique a pu continuer pendant toute la pause : pas de pause inutile, « play » ne fera rien si elle joue.
  await startWork(next, `${overshoot} Une nouvelle session de ${workMinutes(next)} min commence maintenant.`);
}

// Fin d'une pause : la session de travail suivante démarre toute seule, avec la musique.
async function finishBreak(session, next, late, lateMs) {
  if (!next) {
    goIdle();
    message.textContent = `Ta pause devait se terminer ${formatAgo(lateMs)}, pendant que la page n'était pas active : elle a duré plus longtemps que prévu. Clique sur « Démarrer » quand tu veux reprendre.`;
    return;
  }
  await startWork(next, late
    ? `Ta pause devait se terminer ${formatAgo(lateMs)}, mais la page n'était pas active : elle a peut-être duré plus longtemps que prévu. Une nouvelle session de ${workMinutes(next)} min commence maintenant.`
    : `La pause est finie : c'est reparti pour ${workMinutes(next)} min.`);
}

// Lance la musique puis affiche la session de travail `next`, déjà enregistrée par celui qui a pris la fin en charge.
// Si Spotify refuse, on s'arrête là et on explique pourquoi (comme au clic sur « Démarrer »).
async function startWork(next, successMessage) {
  const result = await resumePlayback(next.workMs);
  if (!result.ok) {
    const stored = readSession();
    if (stored && stored.endsAt === next.endsAt) clearSession();
    goIdle();
    message.textContent = `La pause est finie, mais Spotify n'a pas pu lancer la musique. ${explainError(result)}${result.reason === 'expired' ? '' : ' Clique ensuite sur « Démarrer ».'}`;
    return;
  }
  beginRunning(next);
  message.textContent = successMessage;
}

// À l'ouverture de la page, ou quand un autre onglet change la session : que faut-il afficher ?
async function restoreSession({ fromOtherTab = false } = {}) {
  const session = readSession();

  if (!session) {
    // La session a été arrêtée dans un autre onglet.
    if (fromOtherTab && sessionRunning()) {
      goIdle();
      message.textContent = 'La session a été arrêtée dans un autre onglet.';
    }
    return;
  }
  if (currentSession && sameSession(currentSession, session)) return; // déjà affichée

  if (session.paused) {
    beginPaused(session);
    message.textContent = fromOtherTab ? 'La session a été mise en pause dans un autre onglet.' : 'Ta session est en pause : appuie sur « Reprendre le timer » quand tu veux.';
    return;
  }

  const now = Date.now();
  if (session.endsAt - now > session.durationMs + 60 * 1000) {
    clearSession(); // heure de fin absurde (horloge de l'ordinateur modifiée) : on l'oublie
    return;
  }

  timer.stop(); // on remplace l'affichage précédent s'il y en avait un

  if (session.endsAt > now) {
    beginRunning(session);
    const isBreak = session.phase === 'break';
    if (fromOtherTab) message.textContent = isBreak ? 'Une pause est en cours dans un autre onglet.' : 'Une session est en cours dans un autre onglet.';
    else if (document.wasDiscarded) message.textContent = `${isBreak ? 'Ta pause' : 'Ta session'} était en cours : on l'a retrouvée (le navigateur avait mis l'onglet en veille).`;
    else message.textContent = `${isBreak ? 'Ta pause' : 'Ta session'} était en cours : on l'a retrouvée.`;
    return;
  }

  // La phase s'est terminée pendant que la page n'était pas là.
  currentSession = session;
  document.body.classList.add('is-running');
  showPhase(session);
  updateConnectionUi();
  await endPhase(session);
}

// Ce que l'on dit à l'utilisateur quand Spotify refuse une commande de lecture.
const PLAYER_ERRORS = {
  'no-device': 'Aucun appareil Spotify actif. Ouvre Spotify sur un de tes appareils et lance un morceau une fois, puis réessaie.',
  premium: 'Contrôler la lecture demande un compte Spotify Premium.',
  expired: 'Ta connexion à Spotify a expiré. Reconnecte-toi.',
  forbidden: 'Spotify refuse l\'accès. Ton compte n\'est sans doute pas encore autorisé : demande à la personne qui a créé l\'appli de t\'ajouter à sa liste d\'utilisateurs, puis reconnecte-toi.',
  'rate-limit': 'Spotify reçoit trop de requêtes. Attends un instant, puis réessaie.',
  network: 'Impossible de joindre Spotify. Vérifie ta connexion internet.',
  error: 'Spotify a répondu par une erreur inattendue. Réessaie.',
};

// Le texte pour la personne, avec la réponse exacte de Spotify quand elle aide à comprendre un refus.
function explainError(result) {
  const text = PLAYER_ERRORS[result.reason];
  return result.detail && (result.reason === 'forbidden' || result.reason === 'error')
    ? `${text} (Réponse de Spotify : « ${result.detail} »)`
    : text;
}

// Bouton « Animations » : permet de couper les animations décoratives (en plus du réglage du système).
const motionToggle = document.getElementById('motion-toggle');
const MOTION_KEY = 'animations_off';

function setCalm(calm) {
  document.body.classList.toggle('calm', calm);
  motionToggle.setAttribute('aria-pressed', String(calm));
  motionToggle.textContent = calm ? 'Animations : désactivées' : 'Animations : activées';
  try {
    sessionStorage.setItem(MOTION_KEY, calm ? '1' : '0');
  } catch {
    // Stockage indisponible : le choix vaut simplement pour cette page.
  }
}

motionToggle.addEventListener('click', () => {
  setCalm(!document.body.classList.contains('calm'));
});

try {
  if (sessionStorage.getItem(MOTION_KEY) === '1') setCalm(true);
} catch {
  // Stockage indisponible : on garde l'état par défaut.
}

const sessionRunning = () => document.body.classList.contains('is-running');

// Le bouton Démarrer n'est utilisable que si on est connecté à Spotify. « Se déconnecter » l'est toujours,
// même pendant une session : c'est le moyen de tout arrêter et d'effacer ses données.
let wasLoggedIn = false;

function updateConnectionUi() {
  const loggedIn = isLoggedIn();
  connectButton.hidden = loggedIn;
  logoutButton.hidden = !loggedIn;
  startButton.disabled = !loggedIn || sessionRunning();
  startButton.hidden = sessionRunning(); // pendant une session, « Reprendre le timer » est le seul bouton « play »
  stopButton.hidden = !sessionRunning();
  pauseButton.hidden = !sessionRunning();
  updateFormulaUi();
  wasLoggedIn = loggedIn;
}

// Les choix de formule : un groupe de boutons radio (clavier : flèches), fabriqué à partir de config.js.
for (const f of FORMULAS) {
  const label = document.createElement('label');
  label.className = 'formula';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'formula';
  input.value = f.id;
  const text = document.createElement('span');
  text.textContent = `${f.work} / ${f.rest}`;
  label.append(input, text);
  formulaChoices.append(label);
}

// Pendant une session, les choix sont grisés et montrent la formule du cycle en cours. Au repos, ils montrent
// la formule choisie, et l'affichage (timer, bouton Démarrer) suit.
function updateFormulaUi() {
  const running = sessionRunning();
  const shown = running && currentSession
    ? FORMULAS.find((f) => f.work * MINUTE_MS === currentSession.workMs && f.rest * MINUTE_MS === currentSession.restMs)
    : formula;
  for (const input of formulaChoices.querySelectorAll('input')) {
    input.checked = shown !== undefined && input.value === shown.id;
    input.disabled = running;
  }
  if (!running) {
    startLabel.textContent = `Démarrer (${formula.work} min)`;
    timerDisplay.textContent = formatTime(formula.work * 60);
  }
}

formulaChoices.addEventListener('change', (event) => {
  formula = FORMULAS.find((f) => f.id === event.target.value) ?? formula;
  setItem(FORMULA_KEY, formula.id);
  updateFormulaUi();
});

// Un autre onglet a changé de formule : on suit.
onChange((key) => {
  if (key !== FORMULA_KEY && key !== null) return;
  formula = loadFormula();
  updateFormulaUi();
});

connectButton.addEventListener('click', () => {
  login();
});

logoutButton.addEventListener('click', () => {
  const hadSession = sessionRunning();
  timer.stop();
  clearSession(); // plus de session : les autres onglets s'arrêtent aussi
  logout();
  goIdle(); // remet la page au repos et met les boutons à jour
  message.textContent = hadSession
    ? 'La connexion à Spotify a été supprimée de cet appareil et la session est arrêtée. Spotify n\'a pas été mis en pause : fais-le toi-même si besoin.'
    : 'La connexion à Spotify a été supprimée de cet appareil.';
});

startButton.addEventListener('click', async () => {
  message.textContent = '';
  prepareSound();

  // Une session tourne déjà (dans un autre onglet, par exemple) : on ne la double pas.
  const existing = readSession();
  if (existing && (existing.paused || existing.endsAt > Date.now())) {
    await restoreSession({ fromOtherTab: true });
    return;
  }

  startButton.disabled = true;

  // On lance la musique d'abord : si Spotify refuse, le timer ne démarre pas et on explique pourquoi.
  const durations = durationsOf(formula);
  const result = await resumePlayback(durations.workMs);
  if (!result.ok) {
    message.textContent = explainError(result);
    updateConnectionUi();
    return;
  }

  const session = workSession(1, Date.now(), durations);
  saveSession(session); // gardée dans le navigateur : la session survit à un rechargement
  beginRunning(session);
});

// « Pause du timer » fige le temps restant ; « Reprendre le timer » repart de là. Pendant une session de travail, la pause
// met aussi la musique en pause et « Reprendre » la relance (décision D4-A). Pendant la pause de 15 minutes,
// on ne touche pas à la musique.
pauseButton.addEventListener('click', async () => {
  const session = currentSession;
  if (!session) return;
  pauseButton.disabled = true;
  try {
    if (session.paused) await resumeSession(session);
    else await pauseSession(session);
  } finally {
    pauseButton.disabled = false;
  }
});

async function pauseSession(session) {
  const remainingMs = session.endsAt - Date.now();
  if (!timer.isRunning() || remainingMs < 1000) return; // la phase est en train de se terminer : rien à figer
  timer.stop();
  const paused = { ...session, paused: true, remainingMs, endsAt: Date.now() + remainingMs };
  saveSession(paused); // les autres onglets se figent aussi, et un rechargement retrouve la pause
  beginPaused(paused);
  if (session.phase === 'work') {
    const result = await pausePlayback();
    message.textContent = result.ok
      ? `Session en pause. ${result.already ? 'Spotify était déjà en pause.' : 'Spotify est en pause.'} Appuie sur « Reprendre le timer » quand tu veux.`
      : `Session en pause. ${pauseSentence(result)}`;
  } else {
    message.textContent = 'La pause est figée. Appuie sur « Reprendre le timer » quand tu veux.';
  }
}

async function resumeSession(session) {
  // Pendant le travail, on relance d'abord la musique : si Spotify refuse, on reste en pause et on explique pourquoi.
  if (session.phase === 'work') {
    const result = await resumePlayback(session.remainingMs);
    if (!result.ok) {
      message.textContent = `Impossible de reprendre : ${explainError(result)}`;
      return;
    }
  }
  const resumed = { ...session, endsAt: Date.now() + session.remainingMs };
  delete resumed.paused;
  delete resumed.remainingMs;
  saveSession(resumed);
  beginRunning(resumed);
  message.textContent = session.phase === 'work' ? 'C\'est reparti.' : 'La pause reprend.';
}

// « Arrêter » met fin à l'enchaînement. Si la musique joue (session de travail), on la coupe.
stopButton.addEventListener('click', async () => {
  const session = currentSession;
  if (!session) return;
  stopButton.disabled = true;
  timer.stop();
  clearSession(); // les autres onglets s'arrêtent aussi
  const result = session.phase === 'work' ? await pausePlayback() : null;
  goIdle();
  stopButton.disabled = false;
  message.textContent = result ? `C'est arrêté. ${pauseSentence(result)}` : 'C\'est arrêté.';
});

const REDIRECT_MESSAGES = {
  connected: 'Connecté à Spotify.',
  denied: 'Connexion refusée. L\'appli a besoin de ton accord pour contrôler la lecture.',
  error: 'La connexion à Spotify a échoué. Réessaie.',
};

// Après un rechargement, le son n'est autorisé qu'après un premier geste : on le prépare dès qu'il y en a un.
for (const gesture of ['pointerdown', 'keydown']) document.addEventListener(gesture, prepareSound, { once: true });

async function init() {
  updateFormulaUi();

  // Spotify refuse certaines adresses de retour (localhost, http hors 127.0.0.1) : on explique quoi faire.
  const problem = redirectUriProblem();
  if (problem) {
    const port = window.location.port ? `:${window.location.port}` : '';
    message.textContent = problem === 'localhost'
      ? `Ouvre l'appli à l'adresse http://127.0.0.1${port}/ (et pas localhost) pour pouvoir te connecter à Spotify.`
      : 'Spotify n\'accepte que les adresses en https (ou 127.0.0.1). Ouvre l\'appli en https pour pouvoir te connecter.';
    connectButton.disabled = true;
    startButton.disabled = true;
    return;
  }

  // Quand un autre onglet se connecte ou se déconnecte, celui-ci se met à jour tout seul.
  onConnectionChange(() => {
    const before = wasLoggedIn;
    updateConnectionUi();
    if (!before && wasLoggedIn) message.textContent = 'Connecté à Spotify.';
    if (before && !wasLoggedIn) message.textContent = 'La connexion à Spotify a été supprimée dans un autre onglet.';
  });

  // Quand un autre onglet démarre une session, celui-ci l'affiche aussi.
  onSessionChange(() => restoreSession({ fromOtherTab: true }));

  const result = await handleRedirect();
  if (result !== 'none') message.textContent = REDIRECT_MESSAGES[result];
  updateConnectionUi();
  await restoreSession();
}

init();
