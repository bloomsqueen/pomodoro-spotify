# pomodoro-spotify

Timer pomodoro synchronisé avec Spotify : l'utilisateur lance un timer de 45 minutes avec sa propre playlist, et Spotify est mis en pause automatiquement à la fin.

Le `README.md` est la source de vérité sur le périmètre (MVP et hors-périmètre). En cas de doute, il prime sur ce fichier.

## Rôle de Claude
Le propriétaire du dépôt construit sa **première application** et découvre le développement.
- Agis comme un mentor : explique le « pourquoi » de chaque décision technique, en français et avec des mots simples.
- Propose la solution la plus simple qui marche, pas la plus sophistiquée.
- Avance par petites étapes testables. Une étape = un commit.
- Avant une décision qui engage la suite (framework, architecture, nouvelle dépendance), présente 2 options maximum avec une recommandation, puis attends la réponse.
- Ne crée pas de fonctionnalité hors MVP sans accord explicite.

## Périmètre (voir README)
- MVP : connexion Spotify, timer de 45 minutes, pause de Spotify à la fin.
- Hors périmètre : durées libres (les formules toutes faites sont livrées), autres outils musicaux.

## Décisions prises
- Type d'application : **appli web sans backend**.
- Déroulé (décisions D1, D2, D5, D6, D7 du propriétaire, 15 octobre 2026) : un cycle de **travail puis pause** (formule toute faite au choix : 25/5, **45/15 par défaut** ou 50/10, jamais de durées libres ; chaque session garde les durées de son cycle). La musique démarre avec le travail et se coupe à la pause (D5-A) ; elle repart seule à la fin de la pause (D6-A) ; le cycle continue jusqu'à « Arrêter » (D7-A). Avant chaque commande, l'appli lit l'état de Spotify (D1-A) : pas de « play » si ça joue déjà, pas de « pause » si c'est déjà en pause ; un refus 403 « Restriction violated » est traité comme « déjà dans l'état demandé ». Titre de l'onglet « 12:34 · Travail » et carillon à chaque fin de phase, pas de notification du navigateur (D2-A).
- Onglet endormi : si une phase est finie quand la page revient, la suite est traitée tout de suite avec un message honnête (« ta pause a peut-être duré plus longtemps que prévu »). Si la pause a fini il y a plus de 15 minutes, la musique n'est PAS relancée toute seule : la personne clique sur « Démarrer ».
- « Pause du timer » fige le timer et met la musique en pause pendant le travail (D4-A) ; « Reprendre le timer » la relance. Le libellé d'une session figée finit par « · timer en pause » (choix du propriétaire : « Pause · session 1 · timer en pause »). La pause survit à un rechargement et se partage entre onglets. Pendant la pause de 15 min, seul le timer est figé. Pas de fin automatique après une longue pause.
- « Arrêter » met fin au cycle (et coupe la musique si on est en travail). « Se déconnecter » reste cliquable pendant une session : il arrête tout et efface toutes les données, sans mettre Spotify en pause.
- **Aucun serveur ne stocke les jetons Spotify** (décision du propriétaire, 15 octobre 2026) : trop risqué pour la sécurité dès qu'il y aura plusieurs utilisateurs. La pause de 0:00 repose donc sur le navigateur ; voir ses limites dans la section 2 bis de `PRD.md`.
- Services de musique : **Spotify uniquement**. Apple Music et Deezer sont hors périmètre pour l'instant (évalués le 14 octobre 2026, voir la section 10 de `PRD.md`). Le contrôle de la musique est au cœur du produit.
- Playlist : pas de choix de playlist dans le MVP. L'appli reprend la lecture en cours dans l'appli Spotify de l'utilisateur.
- Adresse de retour de la connexion : calculée à partir de l'adresse où l'appli est ouverte (`getRedirectUri` dans `js/spotify.js`), donc la même appli marche en local et en ligne. Chaque adresse doit être déclarée à l'identique dans le Dashboard Spotify (Settings, puis Redirect URIs) : `http://127.0.0.1:8000/` en local, `https://pomodoro-spotify.tela-mellies.workers.dev/` en ligne. Spotify refuse `localhost` et le http hors 127.0.0.1 : l'appli l'explique au lieu de tenter la connexion.
- Connexion Spotify **conservée 7 jours** (décision D3), à partir de la connexion, puis reconnexion obligatoire. Jetons dans `localStorage` (partagé entre tous les onglets), jamais de cookies. La connexion peut se terminer dans un autre onglet que celui où l'on a cliqué : le code secret temporaire est retrouvé grâce au `state` que Spotify renvoie, et les autres onglets se mettent à jour tout seuls. Le bouton « Se déconnecter » efface tout (cliquable aussi pendant une session). Le renouvellement du jeton passe par un verrou entre onglets (Web Locks) : Spotify peut remplacer le jeton de rafraîchissement à chaque usage, et deux onglets qui renouvellent en même temps se déconnecteraient l'un l'autre.
- Si Spotify refuse de lancer la musique (pas d'appareil actif, pas Premium, jeton refusé…), le timer ne démarre pas et un message explique pourquoi.
- Si la pause échoue à 0:00, le message le dit clairement et demande de mettre Spotify en pause à la main.
- Jeton d'accès (valable 1 heure) : renouvelé automatiquement avec le jeton de rafraîchissement. Au clic sur « Démarrer », s'il ne tiendra pas jusqu'à la fin du timer, il est renouvelé tout de suite, pour que la pause de 0:00 ne dépende pas d'un appel réseau fait au dernier moment. Si Spotify refuse le renouvellement (`invalid_grant`), l'utilisateur doit se reconnecter.
- Messages à l'utilisateur : tutoiement, comme sur la page.
- Critère de réussite : « je lance un timer de 45 min, et à 0:00 ma musique Spotify se met en pause toute seule ».

- Stack : **HTML, CSS et JavaScript simples** (modules ES), sans framework, sans outil de build, sans dépendance.

## Décisions ouvertes
À trancher avec le propriétaire avant d'écrire du code. Mettre à jour cette liste au fur et à mesure.
- Aucune pour l'instant.

## Prochaines étapes (dans cet ordre)
1. ~~Retours sur le design de l'accueil~~ : validé par le propriétaire.
2. ~~Remettre la durée à 45 minutes~~ : fait.
3. ~~Renouvellement du jeton d'accès~~ : fait (option A choisie par le propriétaire).
4. PRD de la suite du projet : brouillon dans `PRD.md` (chaque fonctionnalité avec son **output attendu**). Décisions confirmées : D3 (connexion conservée **7 jours**) et D9 (**pas de serveur**). Les autres décisions (D1, D2, D4 à D8, D10, D11, tableau de la section 9) restent à confirmer **avant de coder la fonctionnalité concernée**.
5. **F3 et F4 testées en vrai (onglet épinglé dans Arc : connexion, rechargement, pause à 45 min OK). F1, F2 et F6 codées le 15 octobre 2026, à tester en vrai.** Ordre décidé : F3 puis F4 (connexion conservée, puis timer conservé avec détection d'un onglet endormi). Constat de l'essai réel du 14 octobre 2026 (navigateur Arc) : l'onglet a été déchargé, le timer et la connexion ont été perdus, et la musique n'a jamais été mise en pause, car aucun code ne tourne dans un onglet endormi. Voir la section 2 bis du `PRD.md`. Autre constat (essai avec un onglet épinglé dans Arc, 15 octobre) : la connexion à Spotify peut s'ouvrir dans une autre fenêtre, et les valeurs gardées par onglet (`sessionStorage`) ne sont pas partagées. F3 doit donc utiliser `localStorage` (jetons et valeurs temporaires de la connexion) et mettre à jour l'écran des autres onglets quand la connexion change.
6. Ensuite, suivre l'ordre de la section 5 du PRD, une fonctionnalité à la fois (un commit par étape testable).
7. ~~Mettre à jour la section « Sécurité »~~ : fait avec F3.

## Structure
- `index.html` : la page (connexion, affichage du timer, bouton Démarrer, zone de messages).
- `css/style.css` : le style.
- `js/config.js` : réglages publics (Client ID, scopes, liste des formules).
- `js/spotify.js` : connexion OAuth PKCE (conservée 7 jours, multi-onglets), déconnexion, renouvellement du jeton, reprise et pause de la lecture, calcul de l'adresse de retour.
- `js/storage.js` : stockage du navigateur partagé entre onglets (`localStorage`, avec repli en mémoire si le navigateur le refuse), écoute des changements des autres onglets, verrous entre onglets (gardés quelques secondes après la tâche : mesuré, un onglet peut relire une ancienne valeur juste après l'écriture d'un autre).
- `js/session.js` : la session en cours (heure de fin) gardée dans le navigateur ; un seul onglet « prend en charge » la fin pour n'envoyer qu'une pause.
- `js/signal.js` : titre de l'onglet et petit carillon (Web Audio) à la fin d'une phase.
- `js/timer.js` : le compte à rebours, indépendant de Spotify.
- `js/app.js` : point d'entrée, relie la page, le timer et Spotify.
- `PRD.md` : cahier des charges de la suite (fonctionnalités, output attendu, décisions en attente, risques).


## Design
- Ambiance : skyblog des années 2000 et lofi. Thème jour (ciel bleu et rose) et thème nuit (mode sombre du système, violet).
- Le texte est toujours posé sur un fond uni (panneau, bouton, écran LCD), jamais directement sur le décor. Contraste du texte : 7:1 minimum, en clair et en sombre. **Seule exception voulue par le propriétaire : la section « C'est quoi un pomodoro ? » (F13)**, texte posé directement sur le ciel, sans cadre. En clair, violet très foncé (11,6:1 mesuré) avec une ombre rose sur le titre ; en sombre, rose clair #ffa6d8 (7,1:1 au pire), sans ombre. Le rose vif en clair avait été essayé puis abandonné : illisible (1,5:1).
- Page volontairement simple : un titre, une fenêtre « pomodoro.exe » avec le timer, le choix de formule et les boutons, une courte section « C'est quoi un pomodoro ? » (F13, voulue par le propriétaire le 30 novembre 2026 ; police Georgia italique, papillons et paillettes décoratifs), un pied de page. Pas d'autre texte explicatif (le propriétaire avait retiré le précédent).
- Boutons : rectangles en relief (arêtes claires en haut à gauche, sombres en bas à droite), pas de bords arrondis ni de pilules. Les boutons de session ont un symbole plat (SVG, couleur du texte) **plus** un mot : ▶ Démarrer (45 min), ❚❚ Pause du timer / ▶ Reprendre le timer, ■ Arrêter (choix du propriétaire, « option A », 30 novembre 2026). « Démarrer » est caché pendant une session, pour ne jamais voir deux ▶. Les symboles sont `aria-hidden` : le nom du bouton est son texte. Sur un SVG, cacher avec `toggleAttribute('hidden')` (la propriété `.hidden` n'existe pas).
- Police : Michroma (style Eurostile / Handel Gothic) pour le titre, les étiquettes et les boutons, auto-hébergée dans `fonts/` (licence OFL, fichier de licence à garder). Texte courant en Verdana/Tahoma. Chiffres du timer en Courier New. Aucune police ni image chargée depuis un site externe.
- Les décors (étoiles, notes, cœurs, kaomoji, papillons dessinés en SVG) sont en `aria-hidden`. Les « stickers » autour du timer ne recouvrent jamais les chiffres.
- Les animations respectent `prefers-reduced-motion` et se coupent avec le bouton « Animations » (classe `calm` sur `<body>`). L'égaliseur ne bouge que pendant que le timer tourne (classe `is-running`).
- Boutons inactifs : bordure pointillée, pas seulement une couleur différente.

## Contraintes Spotify
- Contrôler la lecture via l'API exige un compte **Spotify Premium**.
- Il faut une app créée sur le Spotify Developer Dashboard (Client ID).
- Un appareil Spotify actif est nécessaire, sinon l'API renvoie une erreur : gérer ce cas avec un message clair.
- Authentification sans serveur : OAuth avec PKCE. N'utilise jamais de Client Secret dans du code côté navigateur.

## Mise en ligne
- Site publié avec Cloudflare (adresse `https://pomodoro-spotify.tela-mellies.workers.dev/`), à partir de la branche `main` : rien n'est en ligne tant que le travail n'est pas fusionné dans `main`.
- Pas de commande de build : les fichiers du dépôt sont servis tels quels.
- Mode développement de l'appli Spotify : 5 utilisateurs maximum, ajoutés à la main dans le Dashboard, et le propriétaire doit avoir un compte Premium. Spotify réserve aujourd'hui le mode « Extended Quota » (sans limite d'utilisateurs) à des organisations (entreprise enregistrée, environ 250 000 utilisateurs actifs par mois ; d'après des sources secondaires, à revérifier sur la page officielle). Une personne non ajoutée peut se connecter, mais Spotify refuse ensuite chaque commande (403) : l'appli lui dit de demander à être ajoutée et affiche la réponse exacte de Spotify.

## Sécurité
- Aucun secret dans le dépôt. L'appli n'en a pas besoin : le Client ID est public par conception (PKCE) et vit dans `js/config.js`. Il n'y a pas de Client Secret, et il ne faut jamais en ajouter.
- Ne committe jamais de jeton (d'accès ou de rafraîchissement) Spotify. Ils sont gardés dans `localStorage` du navigateur pendant 7 jours au plus (compromis assumé : un script malveillant sur le même site pourrait les lire, d'où l'absence de tout script externe ; sur un ordinateur partagé, « Se déconnecter » les efface). Ils ne sont jamais écrits dans un fichier du dépôt, ni envoyés à un serveur.
- `.env` reste dans `.gitignore` par précaution, au cas où un fichier de ce type serait ajouté un jour.

## Commandes
- Installer : rien à installer.
- Lancer : `python3 -m http.server 8000 --bind 127.0.0.1`, puis ouvrir http://127.0.0.1:8000/ (un serveur est nécessaire : les modules JavaScript ne se chargent pas depuis `file://`, et Spotify exige une URL de retour en `http`).
- Tests : pas encore.

## Conventions
- Commits courts, au présent, en français ou en anglais, mais un seul choix cohérent.
- Branche de travail : `claude/ecstatic-ride-x14865`. Ne pas ouvrir de pull request sans demande.
