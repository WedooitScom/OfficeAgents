# Bureau des agents (OfficeAgents)

Un bureau en 3D, vu du dessus, où tu vois tes sessions Claude Code travailler en temps réel :
chaque session est un agent assis à son poste dans un service (Dev, Marketing, RH), ses sous-agents
s'installent à côté de lui, et quand une session attend ta réponse, son agent vient frapper à la porte
du bureau de direction, le tien. Les appels MCP, skills et web arrivent comme des visiteurs externes
qui passent par l'accueil.

Le moteur (hooks, serveur local, lecture des transcripts, usage) est repris de Palantir. Seule la vue change.
Zéro dépendance côté serveur : Node ≥ 18. La page charge three.js (r128) depuis un CDN.

## Lancer

```sh
npm start          # http://127.0.0.1:4778
npm run demo       # idem, avec des sessions simulées (ou le bouton « Mode démo » dans la page)
PORT=5000 npm start
npm test
```

Le port par défaut est 4778, pour pouvoir tourner en même temps que Palantir (4777).

## Brancher Claude Code

```sh
npm run install-hooks          # ajoute les hooks dans ~/.claude/settings.json (sauvegarde .bak-office)
npm run install-statusline     # optionnel : limites 5 h / 7 jours, coût, contexte
npm run uninstall-hooks
npm run uninstall-statusline
```

Les hooks de Palantir et ceux d'OfficeAgents cohabitent : chacun a son marqueur et son script.
Si tu changes le port, exporte `OFFICE_AGENTS_PORT` dans l'environnement de Claude Code.

## Ce que tu vois

| Dans Claude Code | Dans le bureau |
| --- | --- |
| Une session (projet) | Un agent à un îlot de 4 postes, dans son service |
| Un sous-agent (Task) | Un collègue qui passe au bureau de sa session pour le briefing, puis s'assoit dans le même îlot |
| Édition, lecture, commandes | L'agent tape au clavier ou réfléchit à son poste |
| Notification / attend ta réponse | L'agent fait la queue dans ton bureau, son étiquette clignote en jaune |
| SendMessage entre agents | Les deux agents se retrouvent en salle de réunion |
| Session inactive depuis 15 s | Pause à la cantine (ou aux toilettes) |
| Tests en échec | Anneau rouge clignotant |
| Outil `mcp__x__…`, `Skill`, `WebFetch`, `WebSearch` | Un visiteur externe vient jusqu'au poste de l'agent |
| Fin de session | L'agent quitte le bâtiment |

Le service d'une session est déduit du nom du projet (marketing, seo, site, newsletter… → Marketing ;
rh, recrutement, paie… → RH ; le reste → Dev). Tu peux le changer dans la fiche de l'agent : le choix
est gardé dans le navigateur.

Indicateurs en haut : sessions actives, sous-agents, agents qui t'attendent, jetons et coût du jour,
limites d'usage 5 h et 7 jours (si la status line est branchée). Les écrans du bureau affichent aussi
l'usage et la liste des sessions.

## Fichiers

- `server.js`, `lib/` : serveur local et modèle de données (repris de Palantir)
- `hooks/`, `scripts/` : hooks Claude Code et installation
- `public/index.html`, `public/office.css`, `public/js/office.js` : le bureau 3D
- `docs/maquettes-3-propositions.html` : les 3 maquettes de départ (le style A, « Nuit vitrée », a été retenu)
