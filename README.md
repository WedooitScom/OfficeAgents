# Bureau des agents (OfficeAgents)

Un bureau en 3D, vu du dessus, où tu vois tes sessions Claude Code travailler en temps réel :
chaque session est un agent assis à son poste dans un service (Dev, Marketing, RH), ses sous-agents
s'installent à côté de lui, et quand une session attend ta réponse, son agent vient frapper à la porte
du bureau de direction, le tien. Les appels MCP, skills et web arrivent comme des visiteurs externes
qui passent par l'accueil.

Le moteur (hooks, serveur local, lecture des transcripts, usage) est repris de Palantir. Seule la vue change.
Zéro dépendance côté serveur : Node ≥ 18. three.js (r128, licence MIT) est embarqué dans `public/vendor/` :
le bureau marche sans internet.

## Lancer

```sh
npm start          # http://127.0.0.1:4778
npm run demo       # idem, avec des sessions simulées (ou le bouton « Mode démo » dans la page)
PORT=5000 npm start
npm test
```

Le port par défaut est 4778, pour pouvoir tourner en même temps que Palantir (4777).

## App macOS (standalone)

Comme Palantir : une vraie app avec sa fenêtre, son icône dans la barre des menus et les notifications
quand un agent t'attend. Elle embarque le serveur et le lance toute seule (il faut Node installé : Homebrew,
/usr/local ou nvm, elle le trouve).

```sh
npm run build:mac      # crée dist/Bureau des agents.app (Xcode Command Line Tools requis : swiftc)
open "dist/Bureau des agents.app"
```

Glisse l'app dans /Applications. Le menu de la barre propose « Lancer à l'ouverture de session ».
Dans l'app, la fiche d'une session a un bouton « Aller à cette session » qui ramène sa fenêtre
(Terminal, iTerm, VS Code…) au premier plan.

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
| Session inactive depuis 15 s | Pause : cantine, machine à café, fontaine à eau ou toilettes (change toutes les 2 min) |
| Tests en échec | Anneau rouge clignotant et fumée au-dessus de l'agent |
| Tests qui repassent au vert | Cloche et confettis verts |
| Outil `mcp__x__…`, `Skill`, `WebFetch`, `WebSearch` | Un visiteur externe vient jusqu'au poste de l'agent |
| MCP de messagerie (Gmail, Slack, Outlook…) | Le facteur part de La Poste et apporte le courrier à l'agent |
| Attend ta réponse | Sonnette, et le facteur dépose une lettre sur ton bureau (elle disparaît quand tu as répondu) |
| `Write` (nouveau fichier) | Un livreur apporte un colis sur le bureau de l'agent |
| `gh pr merge` / `git merge` | Confettis et pot à la cantine pour l'équipe (gâteau compris) |
| `rm -rf` | Alarme incendie : gyrophares, lumière rouge, sirène |
| Fin de session | L'agent quitte le bâtiment, l'équipe d'entretien range son bureau |
| Travail entre 22 h et 6 h | L'agent a des cernes jusqu'à la fin de sa session |

Le service d'une session est déduit du nom du projet (marketing, seo, site, newsletter… → Marketing ;
rh, recrutement, paie… → RH ; le reste → Dev). Tu peux le changer dans la fiche de l'agent : le choix
est gardé dans le navigateur.

Indicateurs en haut : sessions actives, sous-agents, agents qui t'attendent, jetons et coût du jour,
limites d'usage 5 h et 7 jours (si la status line est branchée). Les écrans du bureau affichent aussi
l'usage et la liste des sessions.

Et aussi :

- **Machine à café** (cantine) : compteur jetons et $ du jour, jauge par rapport à ton budget quotidien (20 $ par défaut, réglable).
- **Tableau des records** (accueil, et dans le panneau de droite) : employé du mois (le plus de jetons), plus gros refacto (le plus d'éditions), plus longue session. Gardés pour la journée dans le navigateur ; la démo ne compte pas.
- **Jour / nuit** selon ton heure locale (ou forcé dans les réglages).
- **Fiche agent** : ce qu'il fait en ce moment, sa mission, son fil de pensée (dernières actions), les fichiers lus et modifiés, son équipe de sous-agents.
- **Rejouer la journée** : le bureau note toutes les 30 s qui est là et ce qu'il fait (dans le navigateur, uniquement la journée en cours), et le rejoue en accéléré (×1, ×4, ×16). Le direct continue d'arriver pendant ce temps.
- **Réglages** (roue dentée) : sons, ciel, budget café. Le personnel (entretien, livreurs, facteur) se survole pour voir ce qu'il fait.

## Fichiers

- `server.js`, `lib/` : serveur local et modèle de données (repris de Palantir)
- `hooks/`, `scripts/` : hooks Claude Code et installation
- `public/index.html`, `public/office.css`, `public/js/office.js` : le bureau 3D
- `public/vendor/` : three.js r128 et OrbitControls (MIT)
- `macos/` : l'app macOS (Swift, AppKit + WebKit), `npm run build:mac`
- `docs/maquettes-3-propositions.html` : les 3 maquettes de départ (le style A, « Nuit vitrée », a été retenu)
