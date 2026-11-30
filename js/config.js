// Configuration publique de l'appli.
// Le Client ID n'est PAS un secret : avec OAuth PKCE, il est fait pour être visible dans le navigateur.
// Il n'y a aucun Client Secret dans cette appli, et il ne faut jamais en ajouter.

export const SPOTIFY_CLIENT_ID = 'f359a71dcc4f4f9390772ee1bf05aaf5'; // visible dans le Spotify Developer Dashboard
// L'adresse de retour après la connexion n'est pas écrite ici : elle est calculée à partir de l'adresse
// où l'appli est ouverte (voir getRedirectUri dans spotify.js). Chaque adresse utilisée doit être
// déclarée dans le Dashboard Spotify (Settings, puis Redirect URIs) :
//   - en local : http://127.0.0.1:8000/
//   - en ligne : https://pomodoro-spotify.tela-mellies.workers.dev/
export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
];

// Les formules toutes faites (minutes de travail / minutes de pause). Pas de durées libres : une liste courte
// évite les valeurs absurdes et reste simple. 25/5 est la formule classique du pomodoro, 50/10 et 52/17 sont
// les variantes les plus citées (la 52/17 vient d'une étude de l'appli DeskTime, pas d'une étude scientifique).
// 45/15 est celle du propriétaire : c'est la formule choisie au départ.
export const FORMULAS = [
  { id: '25-5', work: 25, rest: 5 },
  { id: '45-15', work: 45, rest: 15 },
  { id: '50-10', work: 50, rest: 10 },
  { id: '52-17', work: 52, rest: 17 },
];
export const DEFAULT_FORMULA_ID = '45-15';
